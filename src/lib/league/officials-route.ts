/**
 * The route side of the captain and club accounts (Phase 5): who manages a
 * team's officials (the division's director or an admin of the team's club),
 * the refusal answers (`leagueApi.officials.<code>`), and the invitation step
 * shared by the team and club routes (create, mail). Route helper: refusals
 * exit.
 */
import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import type { Session } from "next-auth";
import { exit } from "@/lib/api/route";
import { isAdminTier, requireClubOfficialAccess, requireTeamOfficialAccess, requireTournamentAccess, tournamentCheckoutRefusal } from "@/lib/auth-helpers";
import { logAdminAudit } from "@/lib/audit/admin-log";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { notifyUserRegistered } from "@/lib/notify/notify-user-registered";
import { sendInviteAcceptedMail, sendLeagueInviteMail } from "./league-mail";
import {
  createLeagueInvite,
  inviteTargetView,
  loadOfficialTeam,
  type InviteTarget,
  type LeagueInviteRow,
  type OfficialsRefusalCode,
} from "./officials";

export async function officialsRefusal(code: OfficialsRefusalCode, status: number): Promise<never> {
  const tL = await getTranslations("leagueApi");
  return exit(NextResponse.json({ error: tL(`officials.${code}`), code }, { status }));
}

/**
 * The manager of a team's officials: the division's director
 * (`requireTournamentAccess`: never READ_ONLY) or — only for a team the
 * director delegated to its club's admins (`Team.clubAdminsDelegated`, final
 * review B3) — a CLUB_ADMIN of the team's club (`requireClubOfficialAccess`
 * without the owner path: the club's creator gets nothing over a team
 * another organizer linked — review m8).
 * A team official is no manager — a captain does not appoint captains.
 * While the division is checked out to the offline app nobody changes its
 * officials, a club admin included (review m2: the same 409 the director
 * gets; a read passes).
 */
export interface TeamOfficialsManager {
  session: Session;
  userId: string;
  via: "director" | "clubAdmin";
  team: NonNullable<Awaited<ReturnType<typeof loadOfficialTeam>>>;
}

/** `requireTeamOfficialsManager` without exiting: the manager, or the response that refuses. */
export async function teamOfficialsManager(teamId: string): Promise<TeamOfficialsManager | { error: NextResponse }> {
  const team = await loadOfficialTeam(teamId);
  if (!team) {
    const te = await getTranslations("apiError");
    return { error: NextResponse.json({ error: te("notFound") }, { status: 404 }) };
  }
  const director = await requireTournamentAccess(team.tournamentId);
  if (!director.error) return { session: director.session!, userId: director.session!.user.id, via: "director", team };
  const refused = director.error;
  if (refused.status === 401 || refused.status === 409) return { error: refused };
  if (team.leagueClubId && team.clubAdminsDelegated) {
    const club = await requireClubOfficialAccess(team.leagueClubId);
    if (!("error" in club)) {
      const blocked = await tournamentCheckoutRefusal(team.tournamentId, team.tournament);
      if (blocked) return { error: blocked };
      return { session: club.session, userId: club.user.id, via: "clubAdmin", team };
    }
  }
  return { error: refused };
}

export async function requireTeamOfficialsManager(teamId: string): Promise<TeamOfficialsManager> {
  const m = await teamOfficialsManager(teamId);
  if ("error" in m) return exit(m.error);
  return m;
}

/**
 * Who may read a team's officials: its managers (`canManage`: the addresses
 * too) or, not being one, an official of the team itself (the names only).
 * Anyone else: the manager guard's 401 / 404 / the official guard's 403.
 */
export async function requireTeamOfficialsViewer(teamId: string): Promise<{ canManage: boolean }> {
  const found = await teamOfficialsManager(teamId);
  if (!("error" in found)) return { canManage: true };
  if (found.error.status === 401 || found.error.status === 404) return exit(found.error);
  const official = await requireTeamOfficialAccess(teamId, { roles: ["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"], read: true });
  if ("error" in official && official.error) return exit(official.error);
  return { canManage: false };
}

/**
 * Who manages a club's admins: its CLUB_ADMINs and the admin tier. The
 * club's creator appoints none — not even the first one (final review B3:
 * anyone of the manage tier can create a club record, and other organizers
 * link their teams to it; the creator appointing himself would have been the
 * way in). Anyone else: the guard's 401 / 403 / 404; the creator of a club
 * that is no admin of it: 403 `clubAdminsByAdmins`.
 */
export async function requireClubAdminsManager(clubId: string) {
  const found = await requireClubOfficialAccess(clubId, { allowOwner: true });
  if ("error" in found) return exit(found.error);
  if (found.via === "owner" && !isAdminTier(found.user.role)) return officialsRefusal("clubAdminsByAdmins", 403);
  return found;
}

/**
 * A change of a club's admins in the system-level audit log (review m4): a
 * club is no tournament, so its admins' trail goes where the user and token
 * changes go (`AdminAuditEvent`, type USER_UPDATED with
 * `payload.leagueClubOfficial`; the admin's audit page lists it).
 */
export async function auditClubOfficial(input: {
  actor: { id: string; email: string };
  target?: { id: string; email: string } | null;
  step: "invited" | "removed" | "inviteRevoked" | "accepted";
  club: { id: string; name: string };
  details?: Record<string, unknown>;
}): Promise<void> {
  await logAdminAudit({
    type: "USER_UPDATED",
    actor: input.actor,
    target: input.target ?? null,
    payload: { leagueClubOfficial: input.step, clubId: input.club.id, clubName: input.club.name, role: "CLUB_ADMIN", ...(input.details ?? {}) },
  });
}

/** "SK Nord II (Kreisliga, 2026/27)": how an invitation names its team. */
function teamLabel(team: { name: string; tournament: { name: string } }): string {
  return `${team.name} (${team.tournament.name})`;
}

/**
 * Invites `email` to `target` and mails the link (after the row is written;
 * a mail failure does not undo the invitation — it can be sent again).
 * Refusals: `alreadyOfficial` (409), `inviteRateLimited` / `inviteInviterRateLimited` (429).
 */
export async function inviteAndMail(input: {
  email: string;
  target: InviteTarget;
  invitedById: string;
  inviterName: string;
  targetLabel: string;
}) {
  const created = await createLeagueInvite({ email: input.email, target: input.target, invitedById: input.invitedById });
  if (!created.ok) return officialsRefusal(created.code, created.code === "inviteRateLimited" || created.code === "inviteInviterRateLimited" ? 429 : 409);
  const locale = await getLocale();
  await sendLeagueInviteMail({
    to: input.email,
    token: created.token,
    locale,
    inviterName: input.inviterName,
    targetLabel: input.targetLabel,
    role: input.target.role,
  });
  return { id: created.inviteId, expiresAt: created.expiresAt.toISOString() };
}

export { teamLabel };

/** The inviter's display name (the mail names who invites). */
export async function inviterName(userId: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? "";
}

/**
 * What follows an accepted invitation (Phase 5 review M7, m6), after the
 * commit: the audit row with the accepting user (a team grant in the
 * division's activity log, a club grant in the system audit log), one mail to
 * the inviter, and for an account the acceptance created the admins' "new
 * user" notice (as the registration form sends). Mail and notice are
 * fire-and-forget; the audit row is written before the answer.
 */
export async function afterInviteAccepted(input: {
  invite: LeagueInviteRow;
  target: NonNullable<Awaited<ReturnType<typeof inviteTargetView>>>;
  userId: string;
  created: boolean;
}): Promise<void> {
  const { invite, target } = input;
  const [user, inviter] = await Promise.all([
    db.user.findUnique({ where: { id: input.userId }, select: { id: true, name: true, email: true, role: true } }),
    db.user.findUnique({ where: { id: invite.invitedById }, select: { id: true, email: true } }),
  ]);
  if (!user) return;
  const role = target.kind === "team" ? (invite.teamRole ?? "CAPTAIN") : (invite.clubRole ?? "CLUB_ADMIN");
  let label: string;
  if (target.kind === "team") {
    label = `${target.team.name} (${target.division.name})`;
    await logAudit({
      tournamentId: target.division.id,
      actor: userActor(user.id),
      type: "TEAM_UPDATED",
      entity: { type: "team", id: target.team.id },
      meta: { official: "accepted", role, inviteId: invite.id, invitedById: invite.invitedById, newAccount: input.created },
    });
  } else {
    label = target.club.name;
    await auditClubOfficial({
      actor: { id: user.id, email: user.email },
      target: { id: user.id, email: user.email },
      step: "accepted",
      club: target.club,
      details: { inviteId: invite.id, invitedById: invite.invitedById, newAccount: input.created },
    });
  }
  if (inviter) void sendInviteAcceptedMail({ to: inviter.email, locale: await getLocale(), acceptedBy: user.name, targetLabel: label, role });
  if (input.created) {
    const totalUsers = await db.user.count();
    void notifyUserRegistered({ name: user.name, email: user.email, role: "PLAYER", totalUsers });
  }
}
