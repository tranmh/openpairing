/**
 * Captain and club accounts (docs/plans/team-leagues.md, Phase 5): the
 * officials of a team (`TeamOfficial`: CAPTAIN, DEPUTY, MAIL_RECIPIENT) and of
 * a club (`ClubOfficial`: CLUB_ADMIN), their invitations (`LeagueInvite`) and
 * what a user holds ("my teams"). Scoped grants: no global role is created or
 * changed — an invited person keeps (or gets) a PLAYER account.
 *
 * Who manages whom (Phase 5 review m8, docs/plans/role-separation.md):
 * - a team's officials: the division's director (`requireTournamentAccess`)
 *   and, only where the director delegated the team explicitly
 *   (`Team.clubAdminsDelegated`, final review B3), the CLUB_ADMINs of the
 *   team's club — linking the team to a club grants nothing; the club's
 *   creator gets nothing over a team by creating the club;
 * - a club's admins: its admins and the admin tier (final review B3: the
 *   club's creator appoints none, not even the first one).
 *
 * An invitation is bound to the invited address (review M7): only an account
 * of that address (normalized) accepts it.
 *
 * Who sees e-mail addresses: those managers only (`withEmails`); a team
 * official sees the names of the team's officials, never an address.
 */
import type { ClubOfficialRole, Prisma, TeamOfficialRole } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { normalizeEmail } from "@/lib/email/address";
import {
  LEAGUE_INVITE_TTL_MS,
  LEAGUE_INVITES_PER_ADDRESS_HOUR,
  LEAGUE_INVITES_PER_HOUR,
  LEAGUE_INVITES_PER_INVITER_HOUR,
  newLeagueInviteToken,
} from "@/lib/invite-token";
import { ACCOUNT_ROLE } from "@/lib/roles";
import { isTeamSystem } from "@/lib/tournament-types";

type Tx = Prisma.TransactionClient;

/** The refusal codes of the officials routes (`leagueApi.officials.<code>`). */
export const OFFICIALS_REFUSAL_CODES = [
  "inviteRateLimited",
  "inviteInviterRateLimited",
  "alreadyOfficial",
  "teamNotInLeague",
  "officialNotFound",
  "clubAdminsByAdmins",
] as const;
export type OfficialsRefusalCode = (typeof OFFICIALS_REFUSAL_CODES)[number];

/** A team whose officials may be managed: a team of a team tournament. Null: no such team. */
export async function loadOfficialTeam(teamId: string, client: Pick<Tx, "team"> = db) {
  const team = await client.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      name: true,
      tournamentId: true,
      leagueClubId: true,
      clubAdminsDelegated: true,
      tournament: { select: { type: true, name: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true } },
      registration: { select: { email: true } },
    },
  });
  if (!team || !isTeamSystem(team.tournament.type)) return null;
  return team;
}

/** Whether the user is a club admin of `clubId` (one read; false for a null club). */
export async function isClubAdmin(userId: string, clubId: string | null): Promise<boolean> {
  if (!clubId) return false;
  const row = await db.clubOfficial.findFirst({ where: { userId, clubId, role: "CLUB_ADMIN" }, select: { id: true } });
  return row !== null;
}

/** A team's officials and open invitations; e-mails only `withEmails`. */
export async function loadTeamOfficialsView(teamId: string, options: { withEmails: boolean; now?: Date }) {
  const now = options.now ?? new Date();
  const [officials, invites, team] = await Promise.all([
    db.teamOfficial.findMany({
      where: { teamId },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
    }),
    options.withEmails
      ? db.leagueInvite.findMany({
          where: { teamId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          orderBy: { createdAt: "desc" },
          select: { id: true, email: true, teamRole: true, createdAt: true, expiresAt: true },
        })
      : Promise.resolve([]),
    db.team.findUnique({ where: { id: teamId }, select: { registration: { select: { email: true } } } }),
  ]);
  return {
    // Review m11: a team official (not a manager) sees names only — no address, no user id.
    officials: officials.map((o) => ({
      id: o.id,
      role: o.role,
      userId: options.withEmails ? o.user.id : null,
      name: o.user.name,
      email: options.withEmails ? o.user.email : null,
      since: o.createdAt.toISOString(),
    })),
    invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.teamRole, createdAt: i.createdAt.toISOString(), expiresAt: i.expiresAt.toISOString() })),
    // The captain e-mail of the team's registration: the invitation's default address.
    suggestedEmail: options.withEmails ? (team?.registration?.email ?? null) : null,
  };
}

/** A club's admins and open invitations; e-mails only `withEmails`. */
export async function loadClubOfficialsView(clubId: string, options: { withEmails: boolean; now?: Date }) {
  const now = options.now ?? new Date();
  const [officials, invites] = await Promise.all([
    db.clubOfficial.findMany({
      where: { clubId },
      orderBy: { createdAt: "asc" },
      select: { id: true, role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
    }),
    options.withEmails
      ? db.leagueInvite.findMany({
          where: { clubId, teamId: null, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
          orderBy: { createdAt: "desc" },
          select: { id: true, email: true, clubRole: true, createdAt: true, expiresAt: true },
        })
      : Promise.resolve([]),
  ]);
  return {
    officials: officials.map((o) => ({
      id: o.id,
      role: o.role,
      userId: o.user.id,
      name: o.user.name,
      email: options.withEmails ? o.user.email : null,
      since: o.createdAt.toISOString(),
    })),
    invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.clubRole, createdAt: i.createdAt.toISOString(), expiresAt: i.expiresAt.toISOString() })),
  };
}

export type InviteTarget =
  | { kind: "team"; teamId: string; clubId: string | null; role: TeamOfficialRole }
  | { kind: "club"; clubId: string; role: ClubOfficialRole };

/**
 * Creates an invitation for `email` (normalized) and returns its token (to be
 * mailed, never stored). Refused: the address already holds the grant
 * (`alreadyOfficial`); this inviter invited the address
 * `LEAGUE_INVITES_PER_HOUR` times in the last hour, or the address got
 * `LEAGUE_INVITES_PER_ADDRESS_HOUR` from everyone (`inviteRateLimited`); the
 * inviter sent `LEAGUE_INVITES_PER_INVITER_HOUR` (`inviteInviterRateLimited`).
 */
export async function createLeagueInvite(
  input: { email: string; target: InviteTarget; invitedById: string; now?: Date },
): Promise<{ ok: true; token: string; inviteId: string; expiresAt: Date } | { ok: false; code: OfficialsRefusalCode }> {
  const now = input.now ?? new Date();
  const email = normalizeEmail(input.email);
  const user = await db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  if (user) {
    const held =
      input.target.kind === "team"
        ? await db.teamOfficial.findFirst({ where: { userId: user.id, teamId: input.target.teamId, role: input.target.role }, select: { id: true } })
        : await db.clubOfficial.findFirst({ where: { userId: user.id, clubId: input.target.clubId, role: input.target.role }, select: { id: true } });
    if (held) return { ok: false, code: "alreadyOfficial" };
  }
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const [byInviter, toAddressByInviter, toAddress] = await Promise.all([
    db.leagueInvite.count({ where: { invitedById: input.invitedById, createdAt: { gte: hourAgo } } }),
    db.leagueInvite.count({ where: { email, invitedById: input.invitedById, createdAt: { gte: hourAgo } } }),
    db.leagueInvite.count({ where: { email, createdAt: { gte: hourAgo } } }),
  ]);
  if (byInviter >= LEAGUE_INVITES_PER_INVITER_HOUR) return { ok: false, code: "inviteInviterRateLimited" };
  if (toAddressByInviter >= LEAGUE_INVITES_PER_HOUR || toAddress >= LEAGUE_INVITES_PER_ADDRESS_HOUR) return { ok: false, code: "inviteRateLimited" };
  const { token, tokenHash } = newLeagueInviteToken();
  const expiresAt = new Date(now.getTime() + LEAGUE_INVITE_TTL_MS);
  const row = await db.leagueInvite.create({
    data: {
      tokenHash,
      email,
      invitedById: input.invitedById,
      expiresAt,
      createdAt: now,
      ...(input.target.kind === "team"
        ? { teamId: input.target.teamId, teamRole: input.target.role, clubId: input.target.clubId }
        : { clubId: input.target.clubId, clubRole: input.target.role }),
    },
    select: { id: true },
  });
  return { ok: true, token, inviteId: row.id, expiresAt };
}

/** An invitation as the acceptance reads it. */
export const INVITE_SELECT = {
  id: true,
  email: true,
  teamId: true,
  teamRole: true,
  clubId: true,
  clubRole: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  invitedById: true,
  club: { select: { id: true, name: true } },
} as const satisfies Prisma.LeagueInviteSelect;

export type LeagueInviteRow = Prisma.LeagueInviteGetPayload<{ select: typeof INVITE_SELECT }>;

/** What an invitation grants, named for the page (team, division, season; or the club). Null: the team is gone. */
export async function inviteTargetView(invite: LeagueInviteRow) {
  if (invite.teamId) {
    const team = await db.team.findUnique({
      where: { id: invite.teamId },
      select: { id: true, name: true, tournament: { select: { id: true, name: true, event: { select: { name: true, seasonLabel: true } } } } },
    });
    if (!team) return null;
    return {
      kind: "team" as const,
      role: invite.teamRole,
      team: { id: team.id, name: team.name },
      division: { id: team.tournament.id, name: team.tournament.name },
      season: team.tournament.event ? { name: team.tournament.event.name, label: team.tournament.event.seasonLabel } : null,
      club: invite.club ? { id: invite.club.id, name: invite.club.name } : null,
    };
  }
  if (!invite.club) return null;
  return { kind: "club" as const, role: invite.clubRole, club: { id: invite.club.id, name: invite.club.name } };
}

/**
 * `ex***@example.org`: the invitation page and the refusal of another
 * account name the address without spelling it out. Masked on the server:
 * the full address never reaches the client (review m7).
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

/** Whether the account's address is the invited one (normalized: case and the domain's form ignored). */
export function isInvitedAddress(invite: { email: string }, accountEmail: string | null | undefined): boolean {
  return !!accountEmail && normalizeEmail(accountEmail) === normalizeEmail(invite.email);
}

/**
 * Final review M2: whether an account's address is its owner's — a
 * passwordless account signs in only through mailed links; a password
 * account once a password reset through the mailed link (or its creation
 * through an invitation's link) stamped `addressConfirmedAt`.
 */
export function addressConfirmed(account: { passwordHash: string | null; addressConfirmedAt: Date | null }): boolean {
  return account.passwordHash === null || account.addressConfirmedAt !== null;
}

/** The invitation was taken meanwhile (used or revoked): the acceptance's transaction rolls back. */
export class InviteTakenError extends Error {
  constructor() {
    super("league invitation taken meanwhile");
    this.name = "InviteTakenError";
  }
}

/**
 * Accepts an invitation in one transaction (review m6): the new account, if
 * one is asked for, then the stamp and the grant (`acceptLeagueInvite`). A
 * lost race (the invitation used or revoked meanwhile) throws
 * `InviteTakenError` — the account is rolled back with it, so no account is
 * left without its grant. A unique violation of the address surfaces as the
 * Prisma error (the caller answers "sign in first").
 */
export async function acceptLeagueInviteWithAccount(
  invite: LeagueInviteRow,
  input: { userId: string } | { account: { name: string; passwordHash: string } },
  now: Date,
): Promise<{ userId: string; created: boolean }> {
  return db.$transaction(async (tx) => {
    let userId: string;
    let created = false;
    if ("userId" in input) userId = input.userId;
    else {
      const user = await tx.user.create({
        // Final review M2: created through the mailed link — the address is the owner's.
        data: { name: input.account.name, email: normalizeEmail(invite.email), passwordHash: input.account.passwordHash, role: ACCOUNT_ROLE, addressConfirmedAt: now },
        select: { id: true },
      });
      userId = user.id;
      created = true;
    }
    if (!(await acceptLeagueInvite(tx, invite, userId, now))) throw new InviteTakenError();
    return { userId, created };
  });
}

/**
 * Removing a club admin revokes the invitations they sent that are still
 * open (review m3) — club-admin invitations of the club and team-official
 * invitations of the club's teams; an invitation of the division's director
 * or another club stays. Returns how many.
 */
export async function revokeInvitesOfRemovedClubAdmin(
  client: Pick<Tx, "leagueInvite">,
  input: { clubId: string; userId: string; now: Date },
): Promise<number> {
  const res = await client.leagueInvite.updateMany({
    where: { invitedById: input.userId, clubId: input.clubId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: input.now },
  });
  return res.count;
}

/**
 * Accepts an invitation for `userId`: the grant (idempotent: an existing row
 * of the same user, target and role stays), then the invitation stamped as
 * used — conditionally, so of two acceptances at once only one wins (the
 * other gets `false` and rolls back). The caller checked `leagueInviteRefusal`
 * and that the target still exists.
 */
export async function acceptLeagueInvite(tx: Tx, invite: LeagueInviteRow, userId: string, now: Date): Promise<boolean> {
  const stamped = await tx.leagueInvite.updateMany({
    where: { id: invite.id, acceptedAt: null, revokedAt: null },
    data: { acceptedAt: now, acceptedById: userId },
  });
  if (stamped.count !== 1) return false;
  if (invite.teamId && invite.teamRole) {
    await tx.teamOfficial.createMany({
      data: [{ userId, teamId: invite.teamId, role: invite.teamRole, createdById: invite.invitedById }],
      skipDuplicates: true,
    });
  } else if (invite.clubId && invite.clubRole) {
    await tx.clubOfficial.createMany({
      data: [{ userId, clubId: invite.clubId, role: invite.clubRole, createdById: invite.invitedById }],
      skipDuplicates: true,
    });
  }
  return true;
}

/**
 * What a user holds: the teams they are an official of (with division,
 * season, club and roles) and the clubs they administer. The "my teams"
 * overview; one read each.
 */
export async function loadMyLeagueRoles(userId: string) {
  const [teamRows, clubRows] = await Promise.all([
    db.teamOfficial.findMany({
      where: { userId },
      select: {
        role: true,
        team: {
          select: {
            id: true,
            name: true,
            active: true,
            leagueClub: { select: { id: true, name: true } },
            tournament: {
              select: { id: true, name: true, type: true, publicSlug: true, leagueLineups: true, event: { select: { id: true, name: true, seasonLabel: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.clubOfficial.findMany({
      where: { userId },
      select: { role: true, club: { select: { id: true, name: true, shortName: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const teams = new Map<string, { id: string; name: string; active: boolean; club: { id: string; name: string } | null; division: { id: string; name: string; type: string; publicSlug: string | null; leagueMode: boolean }; season: { id: string; name: string; label: string | null } | null; roles: TeamOfficialRole[] }>();
  for (const r of teamRows) {
    if (!isTeamSystem(r.team.tournament.type)) continue;
    const t = teams.get(r.team.id);
    if (t) {
      t.roles.push(r.role);
      continue;
    }
    teams.set(r.team.id, {
      id: r.team.id,
      name: r.team.name,
      active: r.team.active,
      club: r.team.leagueClub,
      division: {
        id: r.team.tournament.id,
        name: r.team.tournament.name,
        type: r.team.tournament.type,
        publicSlug: r.team.tournament.publicSlug,
        leagueMode: r.team.tournament.leagueLineups,
      },
      season: r.team.tournament.event ? { id: r.team.tournament.event.id, name: r.team.tournament.event.name, label: r.team.tournament.event.seasonLabel } : null,
      roles: [r.role],
    });
  }
  return {
    teams: [...teams.values()],
    clubs: clubRows.map((r) => ({ id: r.club.id, name: r.club.name, shortName: r.club.shortName, role: r.role })),
  };
}

/** The e-mail addresses of a team's officials (every role: the mail recipients too), for the match mails. */
export async function loadTeamOfficialEmails(client: Pick<Tx, "teamOfficial">, teamIds: readonly string[]): Promise<{ teamId: string; email: string; name: string }[]> {
  if (teamIds.length === 0) return [];
  const rows = await client.teamOfficial.findMany({
    where: { teamId: { in: [...teamIds] } },
    select: { teamId: true, user: { select: { email: true, name: true } } },
  });
  return rows.map((r) => ({ teamId: r.teamId, email: r.user.email, name: r.user.name }));
}
