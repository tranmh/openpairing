// DB-side token verification (docs/plans/mcp-full-surface.md Part A2).
// NEVER log the plaintext token or its hash.

import { db } from "@/lib/db";
import type { ApiTokenScope, UserRole } from "@/generated/prisma/enums";
import { hashApiToken, looksLikeApiToken, tokenStatus } from "./token";

export interface VerifiedApiToken {
  token: {
    id: string;
    name: string;
    scope: ApiTokenScope;
    allowDestructive: boolean;
    expiresAt: Date | null;
  };
  user: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
  };
}

/**
 * Resolve a plaintext bearer token to its token row + owner. Returns null
 * for anything not usable: wrong shape, unknown hash, revoked, expired,
 * owner missing, or owner still has to change their password (a token must
 * not bypass the force-change gate the browser session is subject to).
 */
export async function verifyApiToken(
  plaintext: string | null | undefined,
  now: Date = new Date(),
): Promise<VerifiedApiToken | null> {
  if (!looksLikeApiToken(plaintext)) return null;

  const row = await db.apiToken.findUnique({
    where: { tokenHash: hashApiToken(plaintext) },
    select: {
      id: true,
      name: true,
      scope: true,
      allowDestructive: true,
      expiresAt: true,
      revokedAt: true,
      user: {
        select: { id: true, email: true, name: true, role: true, mustChangePassword: true },
      },
    },
  });
  if (!row || !row.user) return null;
  if (tokenStatus(row, now) !== "active") return null;
  if (row.user.mustChangePassword) return null;

  return {
    token: {
      id: row.id,
      name: row.name,
      scope: row.scope,
      allowDestructive: row.allowDestructive,
      expiresAt: row.expiresAt,
    },
    user: {
      id: row.user.id,
      email: row.user.email,
      name: row.user.name,
      role: row.user.role,
    },
  };
}

/** `lastUsedAt` is informational; one write per token per window is plenty. */
export const TOUCH_THROTTLE_MS = 5 * 60 * 1000;

// Per-process memo so a busy token doesn't even issue the (no-op) UPDATE on
// every request. The DB-side `lastUsedAt < cutoff` guard keeps multi-instance
// deploys to roughly one write per window as well.
const lastTouched = new Map<string, number>();

/** Test hook: forget the in-process throttle state. */
export function resetTouchThrottleForTests(): void {
  lastTouched.clear();
}

/**
 * Record token usage, throttled to one write per TOUCH_THROTTLE_MS.
 * Fire-and-forget: never throws, never awaited by the request path.
 */
export function touchApiToken(id: string, now: Date = new Date()): void {
  const nowMs = now.getTime();
  const prev = lastTouched.get(id);
  if (prev !== undefined && nowMs - prev < TOUCH_THROTTLE_MS) return;
  lastTouched.set(id, nowMs);

  const cutoff = new Date(nowMs - TOUCH_THROTTLE_MS);
  void db.apiToken
    .updateMany({
      where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: cutoff } }] },
      data: { lastUsedAt: now },
    })
    .catch(() => {
      // Usage tracking is best-effort; a failed write must not fail the request.
    });
}
