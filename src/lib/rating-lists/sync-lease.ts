import { db } from "@/lib/db";

// Cross-process complement to the in-process FIFO in sync-lock.ts: a single
// fixed-id Postgres row claimed via one atomic INSERT … ON CONFLICT … WHERE
// expired (compare-and-set — no advisory locks, which are session-scoped and
// unsafe through Prisma's pool). The holder renews `expiresAt` on a heartbeat;
// a crashed holder's lease is taken over once it expires. This is what keeps
// a one-shot import script (its own Node process, e.g.
// scripts/import-portal64-dump.ts) and the app's sync crons from running a
// large import concurrently.

const LEASE_ID = "rating-list-sync";

export interface SyncLeaseOptions {
  /** Lease lifetime per grant/heartbeat. Default 5 min. */
  ttlMs?: number;
  /** Renewal cadence while fn runs. Default 60 s. */
  heartbeatMs?: number;
  /** Retry cadence while another process holds the lease. Default 5 s. */
  pollMs?: number;
}

const DEFAULTS: Required<SyncLeaseOptions> = {
  ttlMs: 5 * 60 * 1000,
  heartbeatMs: 60 * 1000,
  pollMs: 5 * 1000,
};

/** One CAS attempt: true iff the lease is now ours (free, expired, or new). */
async function tryAcquire(holder: string, ttlMs: number): Promise<boolean> {
  const affected = await db.$executeRaw`
    INSERT INTO "SyncLease" ("id", "holder", "acquiredAt", "expiresAt")
    VALUES (${LEASE_ID}, ${holder}, now(), now() + make_interval(secs => ${ttlMs / 1000}))
    ON CONFLICT ("id") DO UPDATE SET
      "holder"     = EXCLUDED."holder",
      "acquiredAt" = EXCLUDED."acquiredAt",
      "expiresAt"  = EXCLUDED."expiresAt"
    WHERE "SyncLease"."expiresAt" < now()`;
  return affected > 0;
}

/**
 * Run `fn` while holding the cross-process sync lease. Callers queue (poll)
 * while another process holds it — there is no skip path, matching the
 * in-process lock's semantics. Always released in `finally`; a process that
 * dies without releasing is superseded after `ttlMs`.
 */
export async function withSyncLease<T>(
  label: string,
  log: (line: string) => void,
  fn: () => Promise<T>,
  options: SyncLeaseOptions = {},
): Promise<T> {
  const { ttlMs, heartbeatMs, pollMs } = { ...DEFAULTS, ...options };
  const holder = `${label}#pid${process.pid}#${Math.random().toString(36).slice(2, 10)}`;

  let waitedPolls = 0;
  while (!(await tryAcquire(holder, ttlMs))) {
    // First block and then roughly once a minute — enough for the operator
    // audit trail without flooding a multi-hour wait.
    if (waitedPolls === 0 || waitedPolls % Math.max(1, Math.round(60_000 / pollMs)) === 0) {
      const current = await db.syncLease
        .findUnique({ where: { id: LEASE_ID } })
        .catch(() => null);
      log(
        `[${label}] Cross-process sync lease held by ${current?.holder ?? "unknown"}` +
          ` (expires ${current?.expiresAt?.toISOString() ?? "?"}); waiting.`,
      );
    }
    waitedPolls++;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }

  const heartbeat = setInterval(() => {
    void db.$executeRaw`
      UPDATE "SyncLease"
      SET "expiresAt" = now() + make_interval(secs => ${ttlMs / 1000})
      WHERE "id" = ${LEASE_ID} AND "holder" = ${holder}`.catch((error) =>
      log(
        `[${label}] Sync-lease heartbeat failed (lease may be taken over): ` +
          (error instanceof Error ? error.message : String(error)),
      ),
    );
  }, heartbeatMs);
  heartbeat.unref?.();

  try {
    return await fn();
  } finally {
    clearInterval(heartbeat);
    await db.syncLease
      .deleteMany({ where: { id: LEASE_ID, holder } })
      .catch(() => {});
  }
}
