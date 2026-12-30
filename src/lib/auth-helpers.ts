import { NextResponse } from "next/server";
import type { Session } from "next-auth";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { resolveApiSession, type ResolvedApiToken } from "@/lib/api-token/session";
import type { UserRole } from "@/generated/prisma/enums";
import { checkoutGuardResponse, eventCheckoutGuardResponse, localSyncGuardResponse, type CheckoutColumns } from "@/lib/offline/checkout-guard";
import { isTeamSystem } from "@/lib/tournament-types";
import { isLineupDivision } from "@/lib/league/lineup-mode";

export type PermissionLevel = "OWNER" | "FULL" | "OPERATIONS";

/**
 * Read-tier access level. Strict superset of PermissionLevel: "READ_ONLY" is
 * what a foreign ARBITER gets on a tournament they neither own nor
 * collaborate on. Deliberately NOT part of PermissionLevel, so a READ_ONLY
 * value can never reach the mutation gates
 * (requireConfigPermission / requireOwnerPermission) without a type error.
 */
export type TournamentReadAccess = PermissionLevel | "READ_ONLY";

export type AuthUser = {
  id: string;
  role: UserRole;
  email: string;
  name: string;
};
export type RequireAuthResult =
  | { error: NextResponse }
  | {
      session: Session;
      user: AuthUser;
      /**
       * "token" when authenticated by a personal API token (Bearer opk_…).
       * requireAuth() always sets it; optional only so pre-existing test
       * doubles of the success shape stay valid. Treat undefined as "cookie".
       */
      authKind?: "cookie" | "token";
      /** Present only when authKind === "token". */
      apiToken?: ResolvedApiToken;
    };

export type RequireEventAccessResult =
  | { error: NextResponse }
  | {
      session: Session;
      event: { id: string; createdById: string };
      permission: "OWNER";
    };

// Pure role-tier checks live in `@/lib/roles` (dependency-free) so loaders
// and pure lib modules can import them without pulling in the auth stack.
// Re-exported here because API routes and pages conventionally import their
// guards from auth-helpers.
import { canManageTournaments, isAdminTier } from "./roles";
export { canManageTournaments, isAdminTier };

/**
 * Pure ownership check — no side effects, easily testable.
 * Returns true if the user role + ID combination allows access.
 */
export function checkOwnership(
  role: string,
  userId: string,
  tournamentCreatedById: string,
): boolean {
  if (!canManageTournaments(role)) return false;
  if (role === "ADMIN" || role === "SUPER_ADMIN") return true;
  return userId === tournamentCreatedById;
}

/*
 * Pure rule core shared by the per-tournament checks below and the batched
 * sibling resolver (getTournamentAccessBatch in tournament-access.ts), so
 * the two paths cannot disagree.
 */

/**
 * True when the permission depends on a TournamentCollaborator row: a
 * manage-tier user who is neither admin-tier nor the tournament creator.
 */
export function needsCollaboratorLookup(
  role: string,
  userId: string,
  tournamentCreatedById: string,
): boolean {
  if (!canManageTournaments(role)) return false;
  if (role === "ADMIN" || role === "SUPER_ADMIN") return false;
  return userId !== tournamentCreatedById;
}

/** Pure permission rule; `collaboratorPermission` is the row's value or null. */
export function permissionFromParts(
  role: string,
  userId: string,
  tournamentCreatedById: string,
  collaboratorPermission: PermissionLevel | null,
): PermissionLevel | null {
  if (!canManageTournaments(role)) return null;
  if (role === "ADMIN" || role === "SUPER_ADMIN") return "OWNER";
  if (userId === tournamentCreatedById) return "OWNER";
  return collaboratorPermission;
}

/**
 * The columns the read tier needs of a tournament besides its owner: a
 * league-mode division is closed to the foreign-arbiter tier (see
 * `readAccessFromPermission`).
 */
export const READ_ACCESS_TOURNAMENT_SELECT = { createdById: true, type: true, leagueLineups: true } as const;
export type ReadAccessTournament = { type?: string; leagueLineups?: boolean | null };

/**
 * Pure read-tier rule on top of a permission: a foreign ARBITER is READ_ONLY
 * — except on a league-mode division (team leagues, final review B2). Any
 * account can register as ARBITER, and a captain of one team holding such an
 * account would read the other team's lineup before submitting his own, the
 * captain results held back until approval, the director's internal remarks
 * and the squad players materialised from a one-sided lineup. A foreign
 * arbiter sees such a division through its public pages only; a collaborator
 * the director invited keeps his permission.
 */
export function readAccessFromPermission(
  role: string,
  permission: PermissionLevel | null,
  tournament: ReadAccessTournament = {},
): TournamentReadAccess | null {
  if (!canManageTournaments(role)) return null;
  if (permission) return permission;
  if (role !== "ARBITER") return null;
  if (tournament.type !== undefined && isLineupDivision({ type: tournament.type, leagueLineups: tournament.leagueLineups })) return null;
  return "READ_ONLY";
}

/**
 * Determine the permission level for a user on a specific tournament.
 * Returns null if the user has no access.
 */
export async function checkTournamentPermission(
  role: string,
  userId: string,
  tournamentId: string,
  tournamentCreatedById: string,
): Promise<PermissionLevel | null> {
  const collaborator = needsCollaboratorLookup(role, userId, tournamentCreatedById)
    ? await db.tournamentCollaborator.findUnique({
        where: { tournamentId_userId: { tournamentId, userId } },
        select: { permission: true },
      })
    : null;
  return permissionFromParts(
    role,
    userId,
    tournamentCreatedById,
    collaborator?.permission ?? null,
  );
}

/**
 * Read-tier check: like checkTournamentPermission, but a foreign ARBITER
 * (no ownership, no collaborator row) gets "READ_ONLY" instead of null —
 * every arbiter may view every tournament. PLAYER/VIEWER/unknown roles
 * still get null.
 *
 * NEVER use this (or its API wrapper requireTournamentReadAccess) to
 * authorize a mutation — mutating routes keep requireTournamentAccess.
 */
export async function checkTournamentReadAccess(
  role: string,
  userId: string,
  tournamentId: string,
  tournamentCreatedById: string,
  tournament: ReadAccessTournament = {},
): Promise<TournamentReadAccess | null> {
  if (!canManageTournaments(role)) return null;
  const permission = await checkTournamentPermission(
    role, userId, tournamentId, tournamentCreatedById,
  );
  return readAccessFromPermission(role, permission, tournament);
}

/**
 * Authenticate and validate that the user exists in the database.
 * JWT sessions are not re-validated against the DB by default, so a stale
 * token (e.g. from a different environment or after a DB reset) would pass
 * auth() but reference a nonexistent user. This function catches that.
 *
 * Returns `{ session, user, authKind, apiToken? }` on success or a
 * NextResponse error.
 */
export async function requireAuth(): Promise<RequireAuthResult> {
  const te = await getTranslations("apiError");
  // Cookie session OR personal API token (Bearer). Token scope / destructive
  // / cookie-only enforcement happens inside resolveApiSession — see
  // src/lib/api-token/session.ts and docs/plans/mcp-full-surface.md.
  const resolved = await resolveApiSession();
  if (resolved.kind === "denied") {
    return {
      error: NextResponse.json({ error: te(resolved.errorKey) }, { status: resolved.status }),
    };
  }
  if (resolved.kind === "anonymous" || !resolved.session.user?.id) {
    return { error: NextResponse.json({ error: te("unauthorized") }, { status: 401 }) };
  }
  const { session, authKind, apiToken } = resolved;

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true, email: true, name: true },
  });
  if (!user) {
    return { error: NextResponse.json(
      { error: te("sessionInvalid") },
      { status: 401 },
    ) };
  }

  return apiToken ? { session, user, authKind, apiToken } : { session, user, authKind };
}

/**
 * Authorize an ADMIN-only API route. Wraps requireAuth and 403s anything
 * other than ADMIN or SUPER_ADMIN. SUPER_ADMIN is a strict superset of
 * ADMIN — anything ADMIN can do, SUPER_ADMIN can do.
 */
export async function requireAdmin() {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };

  const { role } = authResult.user;
  if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
    const te = await getTranslations("apiError");
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  return authResult;
}

/**
 * Authorize a SUPER_ADMIN-only API route. Used for:
 *  - `/api/admin/system` (leaks env-var presence)
 *  - `/api/admin/jobs/backup-purge` (destructive)
 *  - admin-user POST/PATCH/DELETE that target an ADMIN/SUPER_ADMIN row
 *
 * Plain ADMIN gets 403. See docs/plans/role-separation.md for the rationale.
 */
export async function requireSuperAdmin() {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };

  if (authResult.user.role !== "SUPER_ADMIN") {
    const te = await getTranslations("apiError");
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  return authResult;
}

/**
 * Authorize an API route that may be called by an ARBITER, ADMIN, or
 * SUPER_ADMIN. Used for global tournament-management actions that exist
 * outside a single tournament's ownership scope (e.g. POST /api/tournaments
 * to create a new tournament). Inside an existing tournament, prefer
 * requireTournamentAccess which also enforces collaborator/owner rules.
 *
 * Allow-list semantics (default-deny): any role that is not in the allow
 * list — including PLAYER, VIEWER, and any future/stale role string — is
 * rejected with 403. The previous default-allow check
 * (`if role === "PLAYER" return 403`) silently let VIEWER through when the
 * role was added later.
 */
export async function requireArbiterOrAdmin() {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };

  const { role } = authResult.user;
  if (role !== "ARBITER" && role !== "ADMIN" && role !== "SUPER_ADMIN") {
    const te = await getTranslations("apiError");
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  return authResult;
}

/**
 * Full authorization check for mutating tournament API routes.
 * Verifies: authenticated, user exists in DB, tournament exists, user has access.
 *
 * MUTATION GUARD — never grant READ_ONLY here. Every POST/PUT/PATCH/DELETE
 * handler treats a non-error return as authorization to write, so this
 * function must keep returning a 403 for foreign arbiters. Read access for
 * GET handlers lives in requireTournamentReadAccess below; do not "unify"
 * the two.
 *
 * Returns `{ session, tournament, permission }` on success or a NextResponse error.
 */
export async function requireTournamentAccess(
  tournamentId: string,
  options: {
    /**
     * The offline sync's own routes (checkout, push, check-in, release,
     * `src/app/api/tournaments/[id]/offline/`): they decide on the checkout
     * themselves. Every other caller is refused while the tournament is
     * checked out (TOURNAMENT_CHECKED_OUT, docs/plans/offline-single-binary.md).
     */
    offlineSync?: boolean;
    /**
     * A route that only reads this tournament and writes a NEW one (the copy
     * / test copy): allowed while it is checked out — the copy shows the
     * state of the last upload and is never checked out itself (the sync
     * columns are not cloneable). docs/plans/offline-single-binary.md, finding 53 (e).
     */
    readsOnlyThisTournament?: boolean;
  } = {},
) {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user } = authResult;
  const te = await getTranslations("apiError");

  if (!canManageTournaments(user.role)) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  // Use the DB-verified role (not the JWT claim) — JWT can be stale, and the
  // permission decision must agree with the gate above.
  const role = user.role;

  // The checkout columns ride along with the row this guard reads anyway:
  // with no checkout, nothing else happens (isolation rule 4).
  const row = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, createdById: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true },
  });

  if (!row) {
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }
  const { checkedOutAt, checkedOutById, checkedOutDevice, ...tournament } = row;

  const permission = await checkTournamentPermission(
    role, session.user.id, tournamentId, tournament.createdById,
  );

  if (!permission) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  // One writer while the tournament runs on a laptop (offline sync).
  const checkedOut = options.offlineSync || options.readsOnlyThisTournament
    ? null
    : checkoutGuardResponse(tournamentId, { checkedOutAt, checkedOutById, checkedOutDevice });
  const refused = checkedOut && (await checkedOut);
  if (refused) return { error: refused };
  // The binary's local rules for a tournament synced with openpairing.org
  // (offline profile only; null at once elsewhere).
  const localRule = localSyncGuardResponse(tournamentId);
  const localRefused = localRule && (await localRule);
  if (localRefused) return { error: localRefused };

  // `role` is the DB-verified role (same source the gate above trusts).
  // Callers performing secondary authorization (e.g. assertEventAttachable)
  // MUST use this, never authResult.session.user.role — the JWT claim can be
  // stale and would deny an admin promoted after their last login.
  return { session, tournament, permission, role };
}

/**
 * Authorization check for GET-only tournament API routes. Mirrors
 * requireTournamentAccess (401 stale-JWT, 403 non-manage roles, 404 missing
 * tournament) but grants foreign arbiters "READ_ONLY" instead of a 403.
 *
 * The success shape deliberately uses `access` (TournamentReadAccess), not
 * `permission` (PermissionLevel): a mutating handler accidentally switched to
 * this guard fails to compile when it destructures `permission` or feeds the
 * result into requireConfigPermission / requireOwnerPermission.
 */
export async function requireTournamentReadAccess(tournamentId: string): Promise<
  | { error: NextResponse }
  | {
      session: Session;
      tournament: { id: string; createdById: string };
      access: TournamentReadAccess;
    }
> {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user } = authResult;
  const te = await getTranslations("apiError");

  if (!canManageTournaments(user.role)) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { id: true, ...READ_ACCESS_TOURNAMENT_SELECT },
  });

  if (!tournament) {
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }

  const access = await checkTournamentReadAccess(
    user.role, session.user.id, tournamentId, tournament.createdById, tournament,
  );

  if (!access) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  return { session, tournament, access };
}

/**
 * Full authorization check for Event API routes.
 * Verifies: authenticated, user exists in DB, event exists, user is owner/ADMIN.
 *
 * Events have no collaborator concept (yet), so the permission level is
 * either OWNER (event owner or ADMIN/SUPER_ADMIN) or no access. Mirrors the
 * contract of requireTournamentAccess so callers can use the same
 * destructuring pattern.
 */
export async function requireEventAccess(
  eventId: string,
  /**
   * `checkoutLock`: the event DELETE — refused (TOURNAMENT_CHECKED_OUT) while
   * a tournament of the event is checked out to the offline app
   * (docs/plans/offline-single-binary.md, finding 53).
   * `eventLock`: the event's own writes (the event PUT) — refused while the
   * event itself is checked out as a whole (Phase 3b); a tournament of it
   * checked out alone does not lock the event's settings.
   */
  options: { checkoutLock?: boolean; eventLock?: boolean } = {},
): Promise<RequireEventAccessResult> {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user } = authResult;
  const te = await getTranslations("apiError");

  if (!canManageTournaments(user.role)) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  const event = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      createdById: true,
      ...(options.eventLock ? { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true } : {}),
    },
  });

  if (!event) {
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }

  const isAdminTier = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  if (!isAdminTier && event.createdById !== user.id) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }

  const checkedOut = options.checkoutLock
    ? await eventCheckoutGuardResponse(eventId)
    : options.eventLock
      ? await checkoutGuardResponse(eventId, event as CheckoutColumns)
      : null;
  if (checkedOut) return { error: checkedOut };

  return { session, event: { id: event.id, createdById: event.createdById }, permission: "OWNER" as const };
}

export type RequireLeagueClubAccessResult =
  | { error: NextResponse }
  | { session: Session; club: { id: string; createdById: string } };

/**
 * Guard of a league club's writes (team leagues, docs/plans/team-leagues.md,
 * Phase 2): the club's creator or the admin tier, as an event
 * (`requireEventAccess`). Reading and creating clubs is open to every
 * manage-tier user (`requireArbiterOrAdmin`): a club plays in the leagues of
 * several organizers. 401 / 403 / 404 like the other guards.
 */
export async function requireLeagueClubAccess(clubId: string): Promise<RequireLeagueClubAccessResult> {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user } = authResult;
  const te = await getTranslations("apiError");

  if (!canManageTournaments(user.role)) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }
  const club = await db.leagueClub.findUnique({ where: { id: clubId }, select: { id: true, createdById: true } });
  if (!club) {
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }
  if (!checkOwnership(user.role, user.id, club.createdById)) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }
  return { session, club };
}

// ─── Team leagues, Phase 5: scoped grants (no global role) ──────────────────

export type TeamOfficialRoleName = "CAPTAIN" | "DEPUTY" | "MAIL_RECIPIENT";

/** The roles that act for a team (enter, confirm, lineups, postponements): a mail recipient only receives mails. */
export const ACTING_TEAM_ROLES: readonly TeamOfficialRoleName[] = ["CAPTAIN", "DEPUTY"];

export type RequireTeamOfficialAccessResult =
  | { error: NextResponse }
  | {
      session: Session;
      user: AuthUser;
      team: { id: string; name: string; tournamentId: string; leagueClubId: string | null; active: boolean };
      /** The user's roles on this team (one or more). */
      roles: TeamOfficialRoleName[];
      authKind?: "cookie" | "token";
      /**
       * Phase 5 review m9: why the grant only reads now (null: it acts) —
       * `teamWithdrawn`, `divisionCompleted`, `seasonOver`. Only a read
       * (`read: true`) gets here with one; a write is refused.
       */
      grantEnded: TeamOfficialGrantEnd | null;
    };

/**
 * The checkout lock of a write that is not a tournament route (team-league
 * officials and invitations, Phase 5 review m2): null when the tournament is
 * not checked out or the request only reads, else the explained 409
 * TOURNAMENT_CHECKED_OUT. The one call into the offline profile stays in
 * this seam (src/lib/offline/seams.json).
 */
export async function tournamentCheckoutRefusal(tournamentId: string, row: CheckoutColumns): Promise<NextResponse | null> {
  const checkedOut = checkoutGuardResponse(tournamentId, row);
  return checkedOut ? await checkedOut : null;
}

/**
 * When a team official's grant stops acting (Phase 5 review m9): the team is
 * withdrawn, its division (tournament) is COMPLETED, or its season is over —
 * the season has a next season (it was rolled over; officials who go on are
 * carried to the next season's team by the rollover). The grant then reads
 * (the team page, the match pages, the trail) and writes nothing. Pure.
 */
export type TeamOfficialGrantEnd = "teamWithdrawn" | "divisionCompleted" | "seasonOver";

export function teamOfficialGrantEnd(team: {
  active: boolean;
  tournament: { status: string; event?: { nextSeason?: { id: string } | null } | null };
}): TeamOfficialGrantEnd | null {
  if (!team.active) return "teamWithdrawn";
  if (team.tournament.status === "COMPLETED") return "divisionCompleted";
  if (team.tournament.event?.nextSeason) return "seasonOver";
  return null;
}

/**
 * Guard of a team official's routes (docs/plans/team-leagues.md, Phase 5):
 * the signed-in user holds a `TeamOfficial` row of THIS team with one of
 * `roles` (default: captain or deputy). Scoped strictly: no global role grants
 * it — not ADMIN, not the division's director, not an arbiter with read
 * access (READ_ONLY never reaches it: it reads no tournament permission at
 * all) — and it grants nothing beyond the team's own routes, whatever the
 * account's role (a captain is typically a PLAYER account). The director acts
 * through the tournament routes (`requireTournamentAccess`).
 *
 * Mutation guard: a write is refused while the division is checked out to the
 * offline app (TOURNAMENT_CHECKED_OUT, as `requireTournamentAccess`); a GET
 * passes (`checkoutGuardResponse` lets reads through). A write is also
 * refused once the grant has ended (`teamOfficialGrantEnd`: a withdrawn team,
 * a completed division, a season rolled over — 403 `officialGrantEnded`
 * with the reason); a read route passes `read: true` and gets the reason in
 * `grantEnded`. 401 / 403 / 404 like
 * the other guards; a team of an individual tournament does not exist here
 * (404). Personal API tokens resolve to their owner like every guard
 * (`requireAuth`); their scope is enforced by `resolveApiSession`.
 */
/**
 * Team leagues, final review M2: an account's address can be registered by
 * someone else (no verification at registration) who stays signed in. The
 * scoped league grants (team officials, club admins) therefore honour a
 * cookie session only when it signed in after the account's last address
 * confirmation (`User.addressConfirmedAt`: a password reset through the
 * mailed link, or an account created through an invitation's link). A
 * session issued before that answers 401 `officialSessionStale` (sign in
 * again). Tokens need no check: the password reset that confirms the address
 * revokes every API token minted before it.
 */
export function sessionPredatesConfirmation(
  session: { user?: { signedInAt?: number } } | null | undefined,
  addressConfirmedAt: Date | null | undefined,
  authKind: "cookie" | "token" = "cookie",
): boolean {
  if (!addressConfirmedAt || authKind === "token") return false;
  return (session?.user?.signedInAt ?? 0) < addressConfirmedAt.getTime();
}

/** The 401 of a league grant used by a session older than the address confirmation (null: current). */
export async function officialSessionRefusal(
  session: Session,
  userId: string,
  authKind: "cookie" | "token" = "cookie",
): Promise<NextResponse | null> {
  if (authKind === "token") return null;
  const row = await db.user.findUnique({ where: { id: userId }, select: { addressConfirmedAt: true } });
  if (!sessionPredatesConfirmation(session, row?.addressConfirmedAt, authKind)) return null;
  const tL = await getTranslations("leagueApi");
  return NextResponse.json({ error: tL("officials.sessionStale"), code: "officialSessionStale" }, { status: 401 });
}

export async function requireTeamOfficialAccess(
  teamId: string,
  options: { roles?: readonly TeamOfficialRoleName[]; read?: boolean } = {},
): Promise<RequireTeamOfficialAccessResult> {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user, authKind } = authResult;
  const te = await getTranslations("apiError");
  const allowed = options.roles ?? ACTING_TEAM_ROLES;

  const team = await db.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      name: true,
      tournamentId: true,
      leagueClubId: true,
      active: true,
      tournament: {
        select: { type: true, status: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, event: { select: { nextSeason: { select: { id: true } } } } },
      },
      officials: { where: { userId: user.id }, select: { role: true } },
    },
  });
  if (!team || !isTeamSystem(team.tournament.type)) {
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }
  const roles = team.officials.map((o) => o.role as TeamOfficialRoleName);
  if (!roles.some((r) => allowed.includes(r))) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }
  const stale = await officialSessionRefusal(session, user.id, authKind);
  if (stale) return { error: stale };
  const checkedOut = checkoutGuardResponse(team.tournamentId, team.tournament);
  const refused = checkedOut && (await checkedOut);
  if (refused) return { error: refused };
  const grantEnded = teamOfficialGrantEnd(team);
  if (grantEnded && options.read !== true) {
    const tL = await getTranslations("leagueApi");
    return {
      error: NextResponse.json(
        { error: tL(`officials.grantEnded.${grantEnded}`, { team: team.name }), code: "officialGrantEnded", reason: grantEnded },
        { status: 403 },
      ),
    };
  }

  return {
    session,
    user,
    team: { id: team.id, name: team.name, tournamentId: team.tournamentId, leagueClubId: team.leagueClubId, active: team.active },
    roles,
    authKind,
    grantEnded,
  };
}

export type RequireClubOfficialAccessResult =
  | { error: NextResponse }
  | {
      session: Session;
      user: AuthUser;
      club: { id: string; createdById: string };
      /**
       * `official`: a CLUB_ADMIN of the club; `owner`: the club's creator or
       * the admin tier (`requireLeagueClubAccess`'s rule); `reader`: the
       * manage tier reading (`allowManagers`, GET only).
       */
      via: "official" | "owner" | "reader";
    };

/**
 * Guard of a club's own writes by its officials (Phase 5): the signed-in user
 * holds a `ClubOfficial` row (CLUB_ADMIN) of THIS club. With `allowOwner` the
 * club's creator and the admin tier pass too (the routes the club directory
 * already served them: club data, venues, the club's captains) — `via` says
 * which. Scoped strictly: a club admin reaches only this club's routes, and
 * no other grant (a team official, a tournament permission, READ_ONLY) counts.
 * 401 / 403 / 404 like the other guards.
 */
export async function requireClubOfficialAccess(
  clubId: string,
  options: { allowOwner?: boolean; allowManagers?: boolean } = {},
): Promise<RequireClubOfficialAccessResult> {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user, authKind } = authResult;
  const te = await getTranslations("apiError");

  const club = await db.leagueClub.findUnique({
    where: { id: clubId },
    select: { id: true, createdById: true, officials: { where: { userId: user.id, role: "CLUB_ADMIN" }, select: { id: true } } },
  });
  if (!club) {
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }
  if (club.officials.length > 0) {
    const stale = await officialSessionRefusal(session, user.id, authKind);
    if (stale) return { error: stale };
    return { session, user, club: { id: club.id, createdById: club.createdById }, via: "official" };
  }
  if (options.allowOwner && checkOwnership(user.role, user.id, club.createdById)) {
    return { session, user, club: { id: club.id, createdById: club.createdById }, via: "owner" };
  }
  // The club directory is readable by the whole manage tier (Phase 2's GET rule).
  if (options.allowManagers && canManageTournaments(user.role)) {
    return { session, user, club: { id: club.id, createdById: club.createdById }, via: "reader" };
  }
  return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
}

export type RequireClubRatingAccessResult =
  | { error: NextResponse }
  | {
      session: Session;
      user: AuthUser;
      club: { id: string; name: string };
      /** The user's own active membership, if any. */
      member: { id: string } | null;
      /** A club admin, the club's creator or the admin tier. */
      isAdmin: boolean;
    };

/**
 * Guard of a club's own rating and its games (docs/plans/club-rating.md): the
 * club's active members with an account and its admins (the club's admins,
 * its creator, the admin tier); `adminOnly` = the admins alone.
 */
export async function requireClubRatingAccess(clubId: string, options: { adminOnly?: boolean } = {}): Promise<RequireClubRatingAccessResult> {
  const authResult = await requireAuth();
  if ("error" in authResult) return { error: authResult.error };
  const { session, user, authKind } = authResult;
  const te = await getTranslations("apiError");
  const access = await loadClubRatingAccess(clubId, user);
  if (!access) return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  if (access.viaOfficial) {
    const stale = await officialSessionRefusal(session, user.id, authKind);
    if (stale) return { error: stale };
  }
  if (!access.isAdmin && (options.adminOnly || !access.member)) {
    return { error: NextResponse.json({ error: te("forbidden") }, { status: 403 }) };
  }
  return { session, user, club: access.club, member: access.member, isAdmin: access.isAdmin };
}

/** The rule of `requireClubRatingAccess`, for the pages; null = no such club. */
export async function loadClubRatingAccess(clubId: string, user: { id: string; role: string }) {
  const club = await db.leagueClub.findUnique({
    where: { id: clubId },
    select: {
      id: true,
      name: true,
      createdById: true,
      officials: { where: { userId: user.id, role: "CLUB_ADMIN" }, select: { id: true } },
      members: { where: { userId: user.id, active: true }, select: { id: true } },
    },
  });
  if (!club) return null;
  const owner = checkOwnership(user.role, user.id, club.createdById);
  const official = club.officials.length > 0;
  return {
    club: { id: club.id, name: club.name },
    member: club.members[0] ?? null,
    isAdmin: owner || official,
    isOfficial: official,
    // Admin only through the club grant: a stale session is refused (final review M2).
    viaOfficial: official && !owner,
  };
}

/**
 * Cross-owner guard for attaching a tournament to an event.
 *
 * Rules:
 *  - eventId null/empty → null (detach is always allowed at this layer)
 *  - event missing      → 404 NextResponse
 *  - ADMIN/SUPER_ADMIN  → null (override)
 *  - event owner with manage rights → null
 *  - otherwise          → 403 NextResponse ("you don't own that event")
 *
 * Pure async function: takes an explicit role/userId so callers can supply
 * whichever source they trust. Returns null on success or a NextResponse on
 * error so call sites can do `const err = await assertEventAttachable(...);
 * if (err) return err;`.
 */
export async function assertEventAttachable(
  role: string,
  userId: string,
  eventId: string | null,
): Promise<NextResponse | null> {
  if (!eventId) return null;
  const te = await getTranslations("apiError");
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { createdById: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true },
  });
  if (!event) {
    return NextResponse.json({ error: te("eventNotFound") }, { status: 404 });
  }
  // An event checked out to the offline app as a whole takes no new
  // tournament online (docs/plans/offline-single-binary.md, Phase 3b, C).
  const checkedOut = checkoutGuardResponse(eventId, event);
  if (checkedOut) return (await checkedOut) ?? null;
  if (role === "ADMIN" || role === "SUPER_ADMIN") return null;
  // VIEWER/PLAYER (or any non-manage role) cannot attach even if the
  // event happens to be tied to their userId — they couldn't have
  // created it in the first place.
  if (!canManageTournaments(role)) {
    return NextResponse.json(
      { error: te("eventNotOwned") },
      { status: 403 },
    );
  }
  if (event.createdById === userId) return null;
  return NextResponse.json(
    { error: te("eventNotOwned") },
    { status: 403 },
  );
}

/**
 * Guard for configuration-only routes.
 * Returns a 403 response if the user only has OPERATIONS permission.
 */
export async function requireConfigPermission(
  permission: PermissionLevel,
): Promise<NextResponse | null> {
  if (permission === "OPERATIONS") {
    const te = await getTranslations("apiError");
    return NextResponse.json(
      { error: te("requiresFullAccess") },
      { status: 403 },
    );
  }
  return null;
}

/**
 * Guard for owner-only routes (e.g., collaborator management, tournament deletion).
 * Returns a 403 response if the user is not the tournament owner (or ADMIN).
 */
export async function requireOwnerPermission(
  permission: PermissionLevel,
): Promise<NextResponse | null> {
  if (permission !== "OWNER") {
    const te = await getTranslations("apiError");
    return NextResponse.json(
      { error: te("requiresOwner") },
      { status: 403 },
    );
  }
  return null;
}
