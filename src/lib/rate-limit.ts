import { db } from "@/lib/db";
import { newRowId } from "@/lib/row-id";

/**
 * Shared, persisted rate limiter. Replaces in-process Map counters that would
 * be silently bypassed by any multi-instance deploy (Next.js standalone behind
 * a load balancer) or process restart.
 *
 * Key shape is `<scope>:<dimension>:<dimension>`. Example:
 *   - login:    "login:<ip>:<email-lowercased>"
 *   - register: "register:<ip>"
 *   - search:   "dwz-search:<ip>"
 *
 * The counter is window-based (NOT a token bucket): the first request in a
 * window starts the timer; subsequent requests in the same window increment
 * the counter; once it reaches `max`, requests are denied until the window
 * elapses, at which point the counter resets on the next attempt. A refused
 * attempt does not count and does not move the window.
 *
 * Concurrency (finding 99 of docs/plans/offline-single-binary.md): the count
 * is decided and written by ONE statement, `INSERT … ON CONFLICT (key) DO
 * UPDATE … WHERE <window expired or count < max> RETURNING`, on the row it
 * locks. Two consumes at `max - 1` cannot both pass (the second sees the
 * first's increment), and a row deleted at any moment (a test's clean-up, the
 * nightly prune, `resetRateLimit`) is simply inserted again as a fresh window
 * — never Prisma's P2025 "record not found". The same SQL on PostgreSQL and on
 * PGlite (one session there: trivially serial).
 *
 * A plain read comes first so that a request already over the limit stays a
 * read (a flood of refused attempts writes nothing, as before); it can only
 * refuse with what was true at its read.
 */
export async function consumeRateLimit(
  key: string,
  max: number,
  windowMs: number,
): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const now = Date.now();
  const entry = await db.rateLimitEntry.findUnique({ where: { key } });
  if (entry && entry.windowStart.getTime() + windowMs > now && entry.count >= max) {
    return { allowed: false, retryAfterMs: entry.windowStart.getTime() + windowMs - now };
  }
  // Bounded: a refusal by the statement is re-checked once against a row that
  // vanished or expired between the statement and the read of its window.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const at = attempt === 0 ? now : Date.now();
    if (await countAttempt(key, max, windowMs, at)) return { allowed: true, retryAfterMs: 0 };
    const current = await db.rateLimitEntry.findUnique({ where: { key } });
    if (current && current.windowStart.getTime() + windowMs > at) {
      return { allowed: false, retryAfterMs: Math.max(0, current.windowStart.getTime() + windowMs - at) };
    }
  }
  return { allowed: false, retryAfterMs: 0 };
}

/**
 * The atomic count: true when this attempt was counted (a new row, an expired
 * window restarted at `now`, or `count < max` incremented), false when the
 * locked row is at `max` within its window (nothing written).
 *
 * Timestamps go in as UTC text cast to `timestamp(3)` (the column's type, UTC
 * by Prisma's convention), so the session's time zone never shifts them;
 * "window over" is `windowStart + windowMs <= now`, written as
 * `windowStart <= now - windowMs`.
 */
async function countAttempt(key: string, max: number, windowMs: number, now: number): Promise<boolean> {
  const nowTs = new Date(now).toISOString();
  const cutoffTs = new Date(now - windowMs).toISOString();
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitEntry" ("id", "key", "count", "windowStart")
    VALUES (${newRowId()}, ${key}, 1, ${nowTs}::timestamp(3))
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitEntry"."windowStart" <= ${cutoffTs}::timestamp(3) THEN 1 ELSE "RateLimitEntry"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimitEntry"."windowStart" <= ${cutoffTs}::timestamp(3) THEN ${nowTs}::timestamp(3) ELSE "RateLimitEntry"."windowStart" END
    WHERE "RateLimitEntry"."windowStart" <= ${cutoffTs}::timestamp(3) OR "RateLimitEntry"."count" < ${max}
    RETURNING "count"`;
  return rows.length > 0;
}

/**
 * Reset the counter for a key. Useful after a successful login so the
 * window's prior failed attempts don't penalise a legitimate user.
 */
export async function resetRateLimit(key: string): Promise<void> {
  await db.rateLimitEntry.deleteMany({ where: { key } });
}

/**
 * Whether `key` has used up `max` in its current window — without counting
 * this call (the access slips' failure counters: a check before the attempt,
 * a `consumeRateLimit` only when it fails).
 */
export async function isRateLimited(key: string, max: number, windowMs: number): Promise<{ limited: boolean; retryAfterMs: number }> {
  const entry = await db.rateLimitEntry.findUnique({ where: { key } });
  const now = Date.now();
  if (!entry || entry.windowStart.getTime() + windowMs <= now || entry.count < max) return { limited: false, retryAfterMs: 0 };
  return { limited: true, retryAfterMs: entry.windowStart.getTime() + windowMs - now };
}
