import { Cron } from "croner";
import { db } from "@/lib/db";
import { runJob } from "@/lib/jobs/runner";
import { notifyAdmin } from "@/lib/notify/notify-admin";

/**
 * Nightly clean-up of web push data (docs/plans/web-push-notifications.md §7).
 * Deletes, in this order:
 *
 * 1. the follows of tournaments that finished more than
 *    `PUSH_FOLLOW_RETENTION_DAYS` ago — "finished" as the backup purge
 *    (`backup-purge.ts`) reads it: status COMPLETED and `dateTo`, or
 *    `updatedAt` when the tournament has no end date, before the cutoff;
 * 2. the follows of tournaments that are no longer PUBLISHED or are test
 *    copies (nothing is ever sent for them);
 * 3. subscriptions left without any follow (a player or team deleted, a
 *    backup restored, a tournament deleted: the follows cascade away, the
 *    subscription row stays);
 * 4. the expired rate-limit counters of the follow routes, whose keys hold
 *    the client IP (`push-follow:ip:<ip>`, `push-follow-query:ip:<ip>`).
 *
 * Runs whether push is configured or not: with the VAPID keys removed the
 * stored subscriptions still have to go. The decision is pure
 * (`pushFollowExpiry`); the deletes run in batches.
 *
 * Scheduled in-process, so single-replica only, like the other crons in
 * `src/instrumentation.ts`.
 */

/** Days after a tournament finished until its follows are deleted. */
export const PUSH_FOLLOW_RETENTION_DAYS = 14;
/** Tournament ids per follow delete, subscription ids per subscription delete. */
export const PUSH_PRUNE_BATCH_SIZE = 500;
/** The rate-limit window of the follow routes (both use 15 minutes). */
export const PUSH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
/** Key prefixes of the follow routes' rate-limit counters. */
export const PUSH_RATE_LIMIT_KEY_PREFIXES = ["push-follow:", "push-follow-query:"] as const;

/** Why a tournament's follows are deleted. */
export type PushFollowExpiry = "finished" | "unpublished" | "testCopy";

/** The tournament columns the decision reads. */
export interface PushPruneTournament {
  id: string;
  status: string;
  dateTo: Date | null;
  updatedAt: Date;
  visibility: string;
  isTestCopy: boolean;
}

export interface PushPruneResult {
  /** Follows deleted because their tournament finished more than 14 days ago. */
  finishedFollows: number;
  /** Follows deleted because their tournament is a draft or a test copy. */
  hiddenFollows: number;
  /** Subscriptions deleted because no follow was left. */
  orphanSubscriptions: number;
  /** Expired rate-limit counters of the follow routes deleted. */
  rateLimitEntries: number;
}

type PruneClient = Pick<typeof db, "tournament" | "pushFollow" | "pushSubscription" | "rateLimitEntry">;

export interface PushPruneDeps {
  client?: PruneClient;
  now?: () => Date;
}

/** The moment before which a finished tournament's follows expire. */
export function pushFollowCutoff(now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - PUSH_FOLLOW_RETENTION_DAYS);
  return cutoff;
}

/** Why the follows of `tournament` are deleted, or null when they stay. */
export function pushFollowExpiry(tournament: PushPruneTournament, cutoff: Date): PushFollowExpiry | null {
  if (tournament.isTestCopy) return "testCopy";
  if (tournament.visibility !== "PUBLISHED") return "unpublished";
  if (tournament.status !== "COMPLETED") return null;
  const endedAt = tournament.dateTo ?? tournament.updatedAt;
  return endedAt.getTime() < cutoff.getTime() ? "finished" : null;
}

/** The tournaments whose follows are deleted, split by reason group. */
export function partitionExpiredTournaments(
  tournaments: readonly PushPruneTournament[],
  cutoff: Date,
): { finished: string[]; hidden: string[] } {
  const finished: string[] = [];
  const hidden: string[] = [];
  for (const tournament of tournaments) {
    const expiry = pushFollowExpiry(tournament, cutoff);
    if (expiry === "finished") finished.push(tournament.id);
    else if (expiry !== null) hidden.push(tournament.id);
  }
  return { finished, hidden };
}

/** `ids` in slices of at most `size`. */
export function chunk<T>(ids: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

async function deleteFollowsOf(client: PruneClient, tournamentIds: readonly string[]): Promise<number> {
  let deleted = 0;
  for (const slice of chunk(tournamentIds, PUSH_PRUNE_BATCH_SIZE)) {
    const { count } = await client.pushFollow.deleteMany({ where: { tournamentId: { in: slice } } });
    deleted += count;
  }
  return deleted;
}

async function deleteOrphanSubscriptions(client: PruneClient): Promise<number> {
  let deleted = 0;
  for (;;) {
    const orphans = await client.pushSubscription.findMany({
      where: { follows: { none: {} } },
      select: { id: true },
      take: PUSH_PRUNE_BATCH_SIZE,
    });
    if (orphans.length === 0) break;
    const { count } = await client.pushSubscription.deleteMany({
      where: { id: { in: orphans.map((o) => o.id) }, follows: { none: {} } },
    });
    deleted += count;
    if (orphans.length < PUSH_PRUNE_BATCH_SIZE) break;
  }
  return deleted;
}

/** Deletes expired push follows, orphan subscriptions and expired follow-route rate-limit counters. */
export async function prunePushSubscriptions(
  log: (line: string) => void = (line) => console.log(line),
  deps: PushPruneDeps = {},
): Promise<PushPruneResult> {
  const client = deps.client ?? db;
  const now = deps.now?.() ?? new Date();
  const cutoff = pushFollowCutoff(now);
  log(`[Push Prune] Cutoff: ${cutoff.toISOString()} (${PUSH_FOLLOW_RETENTION_DAYS} days after the tournament ended)`);

  const tournaments = await client.tournament.findMany({
    where: { pushFollows: { some: {} } },
    select: { id: true, status: true, dateTo: true, updatedAt: true, visibility: true, isTestCopy: true },
  });
  const { finished, hidden } = partitionExpiredTournaments(tournaments, cutoff);

  const finishedFollows = await deleteFollowsOf(client, finished);
  log(`[Push Prune] Deleted ${finishedFollows} follow(s) of ${finished.length} finished tournament(s).`);
  const hiddenFollows = await deleteFollowsOf(client, hidden);
  log(`[Push Prune] Deleted ${hiddenFollows} follow(s) of ${hidden.length} draft / test-copy tournament(s).`);

  const orphanSubscriptions = await deleteOrphanSubscriptions(client);
  log(`[Push Prune] Deleted ${orphanSubscriptions} subscription(s) without a follow.`);

  const { count: rateLimitEntries } = await client.rateLimitEntry.deleteMany({
    where: {
      OR: PUSH_RATE_LIMIT_KEY_PREFIXES.map((prefix) => ({ key: { startsWith: prefix } })),
      windowStart: { lt: new Date(now.getTime() - PUSH_RATE_LIMIT_WINDOW_MS) },
    },
  });
  log(`[Push Prune] Deleted ${rateLimitEntries} expired rate-limit counter(s).`);

  return { finishedFollows, hiddenFollows, orphanSubscriptions, rateLimitEntries };
}

let job: Cron | null = null;

/**
 * Start the nightly push prune. Runs daily at 04:15 Europe/Berlin (after the
 * backup purge at 04:00).
 */
export function startPushPruneCron(): void {
  if (job) return;

  job = new Cron("15 4 * * *", { timezone: "Europe/Berlin" }, async () => {
    try {
      await runJob({
        kind: "PUSH_PRUNE",
        trigger: "CRON",
        work: async (log) => {
          const result = await prunePushSubscriptions(log);
          return { metadata: { ...result } };
        },
      });
    } catch (error) {
      console.error("[Push Prune] Cron failed:", error);
      void notifyAdmin({
        category: "CRON_FAILED",
        fingerprintKey: "push-prune-cron",
        subject: "[OpenPairing] push prune cron failed",
        error,
      });
    }
  });

  console.log("[Push Prune] Cron scheduled: daily 04:15 Europe/Berlin");
}
