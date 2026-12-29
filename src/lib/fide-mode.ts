import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { FideModeStatus } from "@/generated/prisma/enums";
import { ApiError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import type { Actor } from "@/lib/audit/actor";

/**
 * FIDE Mode hard lock (docs/plans/fide-endorsement.md, Workstream A).
 *
 * While a tournament is `fideMode = ACTIVE`, the actions below are blocked at
 * the API level. Every blocked route offers an explicit break-glass: sending
 * `breakGlass: true` irreversibly revokes the mode (REVOKED never returns to
 * ACTIVE), writes an audit entry, and lets the action proceed.
 */
export type FideModeBlockedAction =
  | "FORBIDDEN_PAIRS"
  | "MANUAL_PAIRING"
  | "CLUB_PROTECTION"
  | "ACCELERATION_STANDARD"
  | "PAIRING_ALGORITHM_CHANGE"
  | "PAIRING_ENGINE_CHANGE"
  | "ROUND_DELETION"
  | "RATING_TITLE_EDIT"
  // Random starting order, or any re-rank after round 1 (players/resort).
  | "STARTING_RANK_CHANGE"
  // A missed round of a late entrant scored other than zero / the requested-bye value.
  | "LATE_ENTRY_BYE"
  // A type conversion that leaves Swiss (CONVERT_FIDE_MODE, accepted).
  | "TYPE_CONVERSION"
  // A stage pairing another system than Swiss (STAGE_FIDE_MODE, accepted).
  | "STAGE_SYSTEM";

/** Machine-readable discriminator on blocked responses — the UI keys its
 *  break-glass confirmation dialog off this, never off localized text. */
export const FIDE_MODE_LOCKED_CODE = "FIDE_MODE_LOCKED";

/** i18n key (namespace `tournamentApi`) for the blocked-action message. */
export const FIDE_MODE_BLOCKED_I18N_KEY = "fideModeActionBlocked";

type Executor = PrismaClient | Prisma.TransactionClient;

/**
 * Gate a blocked action against the tournament's FIDE-mode state.
 *
 * - `fideMode` NONE/REVOKED → returns `false` (nothing to do, proceed).
 * - `fideMode` ACTIVE and `breakGlass !== true` → throws an {@link ApiError}
 *   (409, `tournamentApi.fideModeActionBlocked`, code `FIDE_MODE_LOCKED`).
 *   Routes translate the key and return the standard `{ error, code }` shape.
 * - `fideMode` ACTIVE and `breakGlass === true` → returns `true`. The caller
 *   MUST then call {@link revokeFideMode} inside the same transaction as the
 *   mutation it is about to perform — the revoke and the action commit (or
 *   roll back) together.
 */
export function assertFideModeAllows(
  tournament: { fideMode: FideModeStatus },
  action: FideModeBlockedAction,
  breakGlass?: boolean,
): boolean {
  if (tournament.fideMode !== "ACTIVE") return false;
  if (breakGlass !== true) {
    throw new ApiError(409, FIDE_MODE_BLOCKED_I18N_KEY, FIDE_MODE_LOCKED_CODE, {
      action,
    });
  }
  return true;
}

/**
 * Irreversibly revoke FIDE mode after a confirmed break-glass: sets
 * `fideMode = REVOKED` + `fideModeRevokedAt` and writes a CRITICAL
 * FIDE_MODE_REVOKED audit entry recording which blocked action was forced.
 * Pass the surrounding transaction client so the revoke commits atomically
 * with the action that triggered it. Returns the two columns it wrote, for a
 * response that echoes the tournament row read before the revoke.
 */
export async function revokeFideMode(
  tx: Executor,
  tournamentId: string,
  actor: Actor,
  action: FideModeBlockedAction,
): Promise<{ fideMode: "REVOKED"; fideModeRevokedAt: Date }> {
  const revokedAt = new Date();
  await tx.tournament.update({
    where: { id: tournamentId },
    data: { fideMode: "REVOKED", fideModeRevokedAt: revokedAt },
  });
  await logAudit(
    {
      tournamentId,
      actor,
      type: "FIDE_MODE_REVOKED",
      entity: { type: "tournament", id: tournamentId },
      before: { fideMode: "ACTIVE" },
      after: { fideMode: "REVOKED", fideModeRevokedAt: revokedAt.toISOString() },
      meta: { action, breakGlass: true },
    },
    tx,
  );
  return { fideMode: "REVOKED", fideModeRevokedAt: revokedAt };
}
