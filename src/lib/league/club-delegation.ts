/**
 * A team's delegation to its club's admins (team leagues, final review B3;
 * `Team.clubAdminsDelegated`). Linking a team to a club grants nothing: the
 * division's director ticks the delegation explicitly, and only then may the
 * club's CLUB_ADMINs manage the team's officials (`teamOfficialsManager`) and
 * the club's squad list of the season (`clubAdminsDelegatedInSeason`).
 *
 * When the delegation ends — the director unticks it, or links the team to
 * another club or none — what the club's side granted the team goes with it:
 * the team's officials and open invitations whose granter / inviter is not
 * one of the division's managers (its owner, a collaborator, the admin
 * tier). Grants of unknown origin (`createdById` null: carried by a rollover
 * or re-linked by a restore) stay.
 */
import type { Prisma } from "@/generated/prisma/client";
import { isAdminTier } from "@/lib/roles";

type Tx = Prisma.TransactionClient;

/** The delegation a team club PUT writes: absent = kept while the club stays, off when it changes. */
export function delegationAfter(
  before: { leagueClubId: string | null; clubAdminsDelegated: boolean },
  body: { leagueClubId: string | null; clubAdminsDelegated?: boolean },
): boolean {
  if (body.leagueClubId === null) return false;
  if (body.clubAdminsDelegated !== undefined) return body.clubAdminsDelegated;
  return before.leagueClubId === body.leagueClubId ? before.clubAdminsDelegated : false;
}

/** Whether the club's side loses its grants with this change. */
export function delegationEnds(
  before: { leagueClubId: string | null; clubAdminsDelegated: boolean },
  after: { leagueClubId: string | null; clubAdminsDelegated: boolean },
): boolean {
  if (!before.leagueClubId) return false;
  return before.leagueClubId !== after.leagueClubId || (before.clubAdminsDelegated && !after.clubAdminsDelegated);
}

/**
 * Remove the team's officials and revoke its open invitations granted by
 * anyone who does not manage the division (inside the caller's transaction,
 * the team row locked). Returns the counts for the answer and the audit.
 */
export async function revokeClubSideGrants(
  tx: Tx,
  input: { teamId: string; tournamentId: string; ownerId: string; now: Date },
): Promise<{ officials: number; invitations: number }> {
  const [officials, invites, collaborators] = await Promise.all([
    tx.teamOfficial.findMany({ where: { teamId: input.teamId, createdById: { not: null } }, select: { id: true, createdById: true } }),
    tx.leagueInvite.findMany({ where: { teamId: input.teamId, acceptedAt: null, revokedAt: null }, select: { id: true, invitedById: true } }),
    tx.tournamentCollaborator.findMany({ where: { tournamentId: input.tournamentId }, select: { userId: true } }),
  ]);
  const granters = new Set([...officials.map((o) => o.createdById!), ...invites.map((i) => i.invitedById)]);
  const adminTier = granters.size
    ? new Set((await tx.user.findMany({ where: { id: { in: [...granters] } }, select: { id: true, role: true } })).filter((u) => isAdminTier(u.role)).map((u) => u.id))
    : new Set<string>();
  const managers = new Set([input.ownerId, ...collaborators.map((c) => c.userId), ...adminTier]);
  const officialIds = officials.filter((o) => !managers.has(o.createdById!)).map((o) => o.id);
  const inviteIds = invites.filter((i) => !managers.has(i.invitedById)).map((i) => i.id);
  if (officialIds.length > 0) await tx.teamOfficial.deleteMany({ where: { id: { in: officialIds } } });
  if (inviteIds.length > 0) await tx.leagueInvite.updateMany({ where: { id: { in: inviteIds } }, data: { revokedAt: input.now } });
  return { officials: officialIds.length, invitations: inviteIds.length };
}
