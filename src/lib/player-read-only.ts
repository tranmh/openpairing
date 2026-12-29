/**
 * What a foreign arbiter (read tier "READ_ONLY", docs/plans/arbiter-read-only-access.md)
 * may not see of a player row. The read-only trade-off covers names, birth
 * years and ratings; these columns stay with the owner, collaborators and
 * admins:
 *   - email: player contact PII
 *   - registeredBy: registrant name / email (the registrations GET keeps the
 *     strict mutation guard to protect exactly this)
 *   - claimCode: profile-claim credential component
 *   - staffRemark: the tournament staff's internal note
 *     (docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase B)
 *
 * One list for every surface that hands player rows to a read-tier viewer:
 * `GET /api/tournaments/[id]/players`, `GET /api/tournaments/[id]` and the
 * dashboard players page payload.
 */
import type { TournamentReadAccess } from "@/lib/auth-helpers";

export const READ_ONLY_HIDDEN_PLAYER_FIELDS = [
  "email",
  "registeredBy",
  "claimCode",
  "staffRemark",
] as const;

export type ReadOnlyHiddenPlayerField = (typeof READ_ONLY_HIDDEN_PLAYER_FIELDS)[number];

/** The row without the columns a read-only viewer may not see. */
export function stripReadOnlyPlayerFields<T extends object>(
  player: T,
): Omit<T, ReadOnlyHiddenPlayerField> {
  const copy: Record<string, unknown> = { ...(player as Record<string, unknown>) };
  for (const field of READ_ONLY_HIDDEN_PLAYER_FIELDS) delete copy[field];
  return copy as Omit<T, ReadOnlyHiddenPlayerField>;
}

/** Whether a viewer with this access sees the full player rows. Unknown
 *  access (`null` / `undefined`) counts as read-only: fail closed. */
export function seesFullPlayerRows(access: TournamentReadAccess | null | undefined): boolean {
  return access === "OWNER" || access === "FULL" || access === "OPERATIONS";
}

/** The player rows as this viewer may see them. */
export function playerRowsForAccess<T extends object>(
  players: T[],
  access: TournamentReadAccess | null | undefined,
): Array<T | Omit<T, ReadOnlyHiddenPlayerField>> {
  return seesFullPlayerRows(access) ? players : players.map(stripReadOnlyPlayerFields);
}

type DashboardPlayerSource = { birthDate: Date | null; createdAt: Date; updatedAt: Date };

/**
 * The dashboard players page's payload for the client `PlayerTable`: the
 * rows this viewer may see (read-only arbiters lose the hidden columns, as on
 * the API) with the dates as ISO strings.
 */
export function dashboardPlayerRows<T extends DashboardPlayerSource>(
  players: T[],
  access: TournamentReadAccess | null | undefined,
) {
  return playerRowsForAccess(players, access).map((p) => ({
    ...p,
    birthDate: p.birthDate ? p.birthDate.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  }));
}
