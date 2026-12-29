/**
 * Start-up of the offline profile (docs/plans/offline-single-binary.md,
 * Phase 1 "Start-up"). `src/instrumentation.ts` calls `startOfflineProfile()`
 * once and returns: none of the hosted start-up runs (DWZ / FIDE sync, the
 * club / ranking / percentile / milestone catch-ups, backup purge and
 * watchdog, push prune, daily summary, reminders, profile erasure, broadcast
 * poller, ingest sync, admin alert mails).
 *
 * In order:
 * 1. the data directory and its sub-directories (`paths.ts`, `data-dir.ts`);
 * 2. `AUTH_SECRET` from the environment, else the data directory's, else a
 *    new one stored there; `AUTH_TRUST_HOST` as the hosted `.env` sets it;
 * 3. `validateEnv()` (the profile needs no `DATABASE_URL`);
 * 4. the database: the first connect opens PGlite and applies the pending
 *    migrations (`prisma-adapter.ts`, the one place they run);
 * 5. the local owner account through the hosted bootstrap
 *    (`src/lib/bootstrap-admin.ts`: an ADMIN, `admin.yml` in the data
 *    directory, mode 0600);
 * 6. a one-time sign-in link for the owner, printed — or, started by the
 *    binary's launcher, handed over in the data directory (`handoff.ts`);
 *    and, under the launcher, new links on its request while the server runs
 *    (`sign-in-requests.ts`: a second start, "press Enter");
 * 7. what the laptop does need: the stale-job reaper and the online-play
 *    sweeper (online play runs on the LAN, docs/plans/online-play.md);
 * 8. process-level error logging (console only: no admin mail offline);
 * 9. when Next's signal handling is off (the launcher): the clean stop that
 *    closes the database on a signal (`shutdown.ts`).
 *
 * Before all of it: the peer stamp (`peer-stamp.ts`, Phase 4) — the socket's
 * address on every request, client-sent forwarded headers removed.
 *
 * A database that cannot be opened (e.g. a newer binary's data) is handed
 * over to the launcher as `start-error.json` before the error propagates.
 */
import { ensureAuthSecret, ensureDataLayout, restrictToOwner } from "./data-dir";
import { classifyStartError, launcherHandoffRequested, writeRequestedSignInLink, writeSignInLink, writeStartError } from "./handoff";
import { offlineDataLayout } from "./paths";
import { installPeerStamp } from "./peer-stamp";
import { installOfflineShutdown, offlineOwnsSignals } from "./shutdown";

export async function startOfflineProfile(): Promise<void> {
  // First, before anything awaits: every request's peer from its socket,
  // client-sent forwarded headers removed (Phase 4, ./peer-stamp.ts).
  installPeerStamp();
  const layout = offlineDataLayout();
  ensureDataLayout(layout);
  const secretSource = ensureAuthSecret(layout);
  process.env.AUTH_TRUST_HOST ??= "true";

  const { validateEnv } = await import("@/lib/env-validation");
  const missing = validateEnv();
  if (missing.length > 0) throw new Error(`[offline] Missing required environment variables: ${missing.join(", ")}`);

  const { db } = await import("@/lib/db");
  try {
    await db.$connect();
  } catch (err) {
    if (launcherHandoffRequested()) writeStartError(layout.root, classifyStartError(err));
    throw err;
  }

  const { bootstrapAdmin } = await import("@/lib/bootstrap-admin");
  await bootstrapAdmin();
  restrictToOwner(layout.adminYml);

  const { issueOwnerSignInLink } = await import("./sign-in-link");
  const link = await issueOwnerSignInLink();
  console.info(`[offline] data directory: ${layout.root} (session secret: ${secretSource})`);
  if (link && launcherHandoffRequested()) {
    writeSignInLink(layout.root, link.url);
    console.info(`[offline] One-time sign-in link for ${link.email} handed to the launcher (password sign-in: see ${layout.adminYml})`);
  } else if (link) {
    console.info(
      `[offline] Sign in as ${link.email} — one-time link, valid 15 minutes:\n\n    ${link.url}\n\n` +
        `[offline] (Password sign-in: see ${layout.adminYml})`,
    );
  } else {
    console.warn("[offline] No sign-in link could be created; use the password in " + layout.adminYml);
  }
  if (launcherHandoffRequested() && typeof process.send === "function") {
    const { installSignInLinkRequests, KEEP_RECENT_LINKS_MS } = await import("./sign-in-requests");
    installSignInLinkRequests({
      on: (handler) => process.on("message", handler),
      mint: async () => (await issueOwnerSignInLink({ keepRecentMs: KEEP_RECENT_LINKS_MS }))?.url ?? null,
      write: (id, url) => writeRequestedSignInLink(layout.root, id, url),
      log: (message) => console.info(message),
    });
  }

  const { reapStaleRunningJobs } = await import("@/lib/jobs/reap-stale-runs");
  await reapStaleRunningJobs().catch((err) => console.error("[offline] reapStaleRunningJobs failed (non-fatal):", err));

  const { startOnlineSweeper } = await import("@/lib/online/sweeper");
  startOnlineSweeper();

  // Phase 3b: the background push of checked-out tournaments / events (a
  // detached timer; nothing happens until the arbiter connected).
  const { startBackgroundSync } = await import("./background-sync");
  startBackgroundSync(async () => (await import("./binary-sync")).defaultBinaryContext(""));
  // Phase 3c: the daily hello (detached timers; never delays the start; off
  // with --no-hello / OPENPAIRING_HELLO=off or the switch on the sync page).
  const { startHello } = await import("./hello");
  startHello(async () => {
    const { defaultBinaryContext, currentConnection } = await import("./binary-sync");
    const ctx = await defaultBinaryContext("");
    return { client: ctx.client, connectedUrl: async () => (await currentConnection(ctx))?.baseUrl ?? null };
  });
  // A rating-list download a stop interrupted starts over: its staging list
  // goes. Detached: the start-up does not wait for it (a download is started
  // by the arbiter, never in the first moments).
  void import("./binary-rating-lists")
    .then((m) => m.discardStagingLists(db))
    .catch((err) => console.error("[offline] discardStagingLists failed (non-fatal):", err));

  // Finding 79: a request the client aborts after the proxy cloned its body
  // must not reach the handlers below (./request-abort-guard.ts).
  (await import("./request-abort-guard")).installRequestAbortGuard();

  // Policy (finding 79): log and keep serving. The binary serves a live
  // tournament on one laptop and nothing restarts it, so exiting would take
  // the tournament down for an error that, in practice, was always a client
  // gone away. Node's warning stands — after a real uncaught exception the
  // state is undefined —, so the rule is that none occur: every stream of the
  // offline code settles its own errors (rating-list download, sync client,
  // request bodies) and the guard above covers Next's request-body clone.
  process.on("unhandledRejection", (reason) => console.error("[Process] unhandledRejection:", reason));
  process.on("uncaughtException", (err) => console.error("[Process] uncaughtException:", err));

  if (offlineOwnsSignals()) {
    installOfflineShutdown({
      close: async () => {
        const { stopOnlineSweeper } = await import("@/lib/online/sweeper");
        stopOnlineSweeper();
        (await import("./background-sync")).stopBackgroundSync();
        (await import("./hello")).stopHello();
        await db.$disconnect();
        await (await import("./prisma-adapter")).closeOfflinePGlite();
      },
      exit: (code) => process.exit(code),
      log: (message) => console.info(message),
      on: (signal, handler) => process.on(signal, handler),
    });
  }
}
