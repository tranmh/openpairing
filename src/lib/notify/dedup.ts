import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import type { NotifyCategory } from "./categories";

/**
 * Two-pass 32-bit FNV-1a → 16-char hex. We avoid `node:crypto` so this module
 * stays runtime-agnostic (Edge or Node) and avoids BigInt (the project targets
 * ES2017). Collision resistance isn't security-critical — fingerprints only
 * key dedup bookkeeping in our own DB.
 */
function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    // FNV-1a 32-bit prime is 0x01000193; use Math.imul for safe 32-bit mul.
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function hash16Hex(input: string): string {
  const a = fnv1a32(input, 0x811c9dc5);
  const b = fnv1a32(`${input}|salt`, 0xdeadbeef);
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function computeFingerprint(category: NotifyCategory, key: string): string {
  return hash16Hex(`${category}:${key}`);
}

function dedupWindowMs(): number {
  const minutes = parseInt(process.env.ADMIN_NOTIFICATION_DEDUP_MINUTES || "60", 10);
  return Math.max(1, minutes) * 60 * 1000;
}

export interface ShouldSendResult {
  send: boolean;
  count: number;
}

/**
 * Decide whether to send a notification with the given fingerprint.
 *
 * If the same fingerprint was last notified within the dedup window, suppress
 * the email and bump count + pendingCount + lastSeenAt. Otherwise allow the
 * send and reset lastNotifiedAt to now.
 */
export async function shouldSend(
  fingerprint: string,
  meta: { category: NotifyCategory; subject: string; lastError?: string },
): Promise<ShouldSendResult> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - dedupWindowMs());

  const existing = await db.errorNotification.findUnique({
    where: { fingerprint },
    select: { lastNotifiedAt: true, count: true },
  });

  if (!existing) {
    try {
      await db.errorNotification.create({
        data: {
          fingerprint,
          category: meta.category,
          subject: meta.subject,
          lastError: meta.lastError ?? null,
          firstSeenAt: now,
          lastSeenAt: now,
          lastNotifiedAt: now,
          count: 1,
          pendingCount: 0,
        },
      });
      return { send: true, count: 1 };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // We lost a concurrent-insert race. Another caller already wrote the row
      // and (presumably) sent the email; treat ours as a duplicate and bump the
      // suppression counters instead of dropping it on the floor.
      const updated = await db.errorNotification.update({
        where: { fingerprint },
        data: {
          subject: meta.subject,
          lastError: meta.lastError ?? null,
          lastSeenAt: now,
          count: { increment: 1 },
          pendingCount: { increment: 1 },
        },
        select: { count: true },
      });
      return { send: false, count: updated.count };
    }
  }

  if (existing.lastNotifiedAt > cutoff) {
    const updated = await db.errorNotification.update({
      where: { fingerprint },
      data: {
        subject: meta.subject,
        lastError: meta.lastError ?? null,
        lastSeenAt: now,
        count: { increment: 1 },
        pendingCount: { increment: 1 },
      },
      select: { count: true },
    });
    return { send: false, count: updated.count };
  }

  const updated = await db.errorNotification.update({
    where: { fingerprint },
    data: {
      subject: meta.subject,
      lastError: meta.lastError ?? null,
      lastSeenAt: now,
      lastNotifiedAt: now,
      count: { increment: 1 },
    },
    select: { count: true },
  });
  return { send: true, count: updated.count };
}
