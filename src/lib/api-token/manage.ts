// Shared create/revoke plumbing for the token-management routes
// (/api/me/tokens*, /api/admin/users/[id]/tokens*). Audit rows go to the
// system-level admin audit log (AdminAuditEvent) because tokens are not
// tournament-scoped.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { logAdminAudit } from "@/lib/audit/admin-log";
import {
  activeApiTokenWhere,
  apiTokenPublicSelect,
  type ApiTokenCreate,
  type ApiTokenRowLike,
} from "@/lib/validations/api-token";
import { MAX_ACTIVE_TOKENS_PER_USER, generateApiToken } from "./token";

type Party = { id: string; email: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Interactive-transaction budget. Prisma's 5 s default expired under load
 * (P2028 → 500 on token create, seen in the e2e run while the dev server was
 * busy); these transactions are tiny, so a longer ceiling only matters when
 * the DB or event loop is saturated.
 */
const TX_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;

export type CreateApiTokenResult =
  | { ok: true; plaintext: string; row: ApiTokenRowLike }
  | { ok: false; reason: "limitReached" };

/**
 * Mint a token for `user`. Enforces MAX_ACTIVE_TOKENS_PER_USER and writes
 * API_TOKEN_CREATED in the same transaction. The plaintext is returned once
 * and never stored or logged.
 *
 * The count-then-insert runs at Serializable isolation (retried on P2034) so
 * two concurrent creates at 24 active tokens cannot both pass the cap check.
 */
export async function createApiTokenForUser(
  user: Party,
  input: ApiTokenCreate,
  now: Date = new Date(),
): Promise<CreateApiTokenResult> {
  const generated = generateApiToken();
  const expiresAt = input.expiresInDays === null ? null : new Date(now.getTime() + input.expiresInDays * DAY_MS);

  return db.$transaction(async (tx) => {
    // Per-user advisory lock: serialises concurrent creates for the same user
    // (closing the count-then-insert cap race) without the cross-user
    // serialization conflicts a Serializable transaction produced under load.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
    const active = await tx.apiToken.count({
      where: { userId: user.id, ...activeApiTokenWhere(now) },
    });
    if (active >= MAX_ACTIVE_TOKENS_PER_USER) {
      return { ok: false as const, reason: "limitReached" as const };
    }
    const row = await tx.apiToken.create({
      data: {
        userId: user.id,
        name: input.name,
        tokenHash: generated.hash,
        tokenPrefix: generated.prefix,
        scope: input.scope,
        allowDestructive: input.allowDestructive,
        expiresAt,
      },
      select: apiTokenPublicSelect,
    });
    await logAdminAudit(
      {
        type: "API_TOKEN_CREATED",
        actor: user,
        target: user,
        payload: {
          tokenId: row.id,
          name: row.name,
          prefix: row.tokenPrefix,
          scope: row.scope,
          allowDestructive: row.allowDestructive,
          expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
          by: "self",
        },
      },
      tx,
    );
    return { ok: true as const, plaintext: generated.plaintext, row };
  }, TX_OPTIONS);
}

export async function listApiTokensForUser(userId: string): Promise<ApiTokenRowLike[]> {
  return db.apiToken.findMany({
    where: { userId },
    select: apiTokenPublicSelect,
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Revoke one of `target`'s tokens. Returns null when the token doesn't exist
 * or belongs to someone else (callers answer 404 either way, so token ids
 * can't be probed across users). Revoking an already-revoked token is an
 * idempotent no-op that writes no second audit row.
 */
export async function revokeApiTokenForUser(args: {
  tokenId: string;
  target: Party;
  actor: Party;
  by: "self" | "admin";
  now?: Date;
}): Promise<ApiTokenRowLike | null> {
  const now = args.now ?? new Date();
  const existing = await db.apiToken.findFirst({
    where: { id: args.tokenId, userId: args.target.id },
    select: apiTokenPublicSelect,
  });
  if (!existing) return null;
  if (existing.revokedAt) return existing;

  return db.$transaction(async (tx) => {
    const row = await tx.apiToken.update({
      where: { id: existing.id },
      data: { revokedAt: now },
      select: apiTokenPublicSelect,
    });
    await logAdminAudit(
      {
        type: "API_TOKEN_REVOKED",
        actor: args.actor,
        target: args.target,
        payload: {
          tokenId: row.id,
          name: row.name,
          prefix: row.tokenPrefix,
          by: args.by,
        },
      },
      tx,
    );
    return row;
  }, TX_OPTIONS);
}

/** Why every token of a user was revoked at once (API_TOKEN_REVOKED payload `by`). */
export type BulkApiTokenRevokeReason = "password-change" | "password-reset" | "admin-reset";

/**
 * Revoke every still-active (non-revoked) token of `user` inside the caller's
 * transaction (the one that changes or resets the password) so a leaked
 * token cannot outlive the credential rotation. Writes ONE API_TOKEN_REVOKED
 * row `{ by: reason, count }` when at least one token was revoked (no row
 * for users without tokens). `actor` defaults to the user themself.
 * Returns the number of tokens revoked.
 */
export async function revokeAllApiTokensForUser(
  tx: Prisma.TransactionClient,
  user: Party,
  reason: BulkApiTokenRevokeReason,
  opts: { actor?: Party; now?: Date } = {},
): Promise<number> {
  const now = opts.now ?? new Date();
  const { count } = await tx.apiToken.updateMany({
    where: { userId: user.id, revokedAt: null },
    data: { revokedAt: now },
  });
  if (count > 0) {
    await logAdminAudit(
      {
        type: "API_TOKEN_REVOKED",
        actor: opts.actor ?? user,
        target: user,
        payload: { by: reason, count },
      },
      tx,
    );
  }
  return count;
}
