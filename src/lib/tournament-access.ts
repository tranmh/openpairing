import { cache } from "react";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  checkTournamentReadAccess,
  needsCollaboratorLookup,
  permissionFromParts,
  readAccessFromPermission,
  READ_ACCESS_TOURNAMENT_SELECT,
  type PermissionLevel,
  type TournamentReadAccess,
} from "@/lib/auth-helpers";

export type DashboardAccess = {
  access: TournamentReadAccess;
  /** Foreign ARBITER viewing someone else's tournament: hide every edit control. */
  readOnly: boolean;
  /** OWNER or FULL: may touch configuration (settings, backups). */
  canAccessConfig: boolean;
  userId: string;
};

/**
 * Per-request access resolver for dashboard pages and components.
 *
 * Wrapped in React cache() so layout, page, and TournamentHero share one
 * auth() + tournament lookup per request instead of re-deriving permission
 * independently. Returns null when there is no session, the tournament does
 * not exist, or the role has no dashboard access at all (PLAYER/VIEWER) —
 * callers redirect to the public view in that case.
 *
 * Read tier only: never use this to authorize a mutation. API routes keep
 * requireTournamentAccess / requireTournamentReadAccess.
 *
 * The role is resolved from the DB, never from the JWT claim. A JWT can be
 * stale — e.g. a user promoted to ADMIN after their last login still carries
 * their old role in the token. The mutation guard (requireTournamentAccess via
 * requireAuth) already re-reads the DB role; this resolver MUST agree with it,
 * otherwise the dashboard hides admin affordances (backup export, restore,
 * edit) that the API would happily grant. A token for a since-deleted user
 * resolves to no access.
 */
export const getTournamentAccess = cache(
  async (tournamentId: string): Promise<DashboardAccess | null> => {
    const session = await auth();
    if (!session?.user?.id) return null;

    const [user, tournament] = await Promise.all([
      db.user.findUnique({
        where: { id: session.user.id },
        select: { role: true },
      }),
      db.tournament.findUnique({
        where: { id: tournamentId },
        select: READ_ACCESS_TOURNAMENT_SELECT,
      }),
    ]);
    if (!user) return null;
    if (!tournament) return null;

    const access = await checkTournamentReadAccess(
      user.role,
      session.user.id,
      tournamentId,
      tournament.createdById,
      tournament,
    );
    if (!access) return null;

    return toDashboardAccess(access, session.user.id);
  },
);

/** Shared shape mapping, used by the single and the batched resolver. */
export function toDashboardAccess(
  access: TournamentReadAccess,
  userId: string,
): DashboardAccess {
  return {
    access,
    readOnly: access === "READ_ONLY",
    canAccessConfig: access === "OWNER" || access === "FULL",
    userId,
  };
}

/**
 * Batched getTournamentAccess for a set of tournament ids (the siblings of
 * an event): one DB-role lookup, one owner lookup and at most one
 * collaborator query, whatever the number of tournaments. Takes ids only —
 * ownership is always read from the DB, never supplied by the caller — and
 * an id that does not exist maps to null, exactly like getTournamentAccess.
 * Applies the same pure rules (needsCollaboratorLookup / permissionFromParts /
 * readAccessFromPermission) as the per-tournament path, so each entry equals
 * getTournamentAccess(id) for the same session. Read tier only.
 */
export async function getTournamentAccessBatch(
  tournamentIds: readonly string[],
): Promise<Map<string, DashboardAccess | null>> {
  const result = new Map<string, DashboardAccess | null>(
    tournamentIds.map((id) => [id, null]),
  );
  if (tournamentIds.length === 0) return result;

  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return result;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user) return result;
  const role = user.role;

  const tournaments = await db.tournament.findMany({
    where: { id: { in: [...result.keys()] } },
    select: { id: true, ...READ_ACCESS_TOURNAMENT_SELECT },
  });

  const lookupIds = tournaments
    .filter((t) => needsCollaboratorLookup(role, userId, t.createdById))
    .map((t) => t.id);
  const rows = lookupIds.length
    ? await db.tournamentCollaborator.findMany({
        where: { userId, tournamentId: { in: lookupIds } },
        select: { tournamentId: true, permission: true },
      })
    : [];
  const byTournament = new Map<string, PermissionLevel>(
    rows.map((r) => [r.tournamentId, r.permission]),
  );

  for (const t of tournaments) {
    const permission = permissionFromParts(
      role,
      userId,
      t.createdById,
      byTournament.get(t.id) ?? null,
    );
    const access = readAccessFromPermission(role, permission, t);
    result.set(t.id, access ? toDashboardAccess(access, userId) : null);
  }
  return result;
}
