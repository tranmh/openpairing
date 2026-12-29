import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, exit, parseBody, route } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements, pickBlockToAnswer } from "@/lib/blocks/acks";
import { jointTeamBlock } from "@/lib/league/team-lists";
import { readDivisionSquadRules } from "@/lib/league/squad-rules";
import { clubTeamDisplayName, clubTeamNumberConflict } from "@/lib/league/clubs";
import { loadSeasonClubTeams } from "@/lib/league/club-store";
import { isLeagueDivisionType } from "@/lib/tournament-types";
import { teamClubSchema } from "@/lib/validations/league";
import { delegationAfter, delegationEnds, revokeClubSideGrants } from "@/lib/league/club-delegation";

type Params = { id: string; teamId: string };

/**
 * The club a team plays for and its number in it ("Club II"; team leagues,
 * docs/plans/team-leagues.md, Phase 2). Team tournaments only; a club's
 * number is one team per season (409 clubTeamNumberTaken). `null` / `null`
 * unlinks the team. `clubAdminsDelegated` (final review B3): the director's
 * explicit delegation of the team to the club's admins; when it ends (unticked,
 * another club, none) the officials and open invitations the club's side
 * granted the team go (`revokeClubSideGrants`). `secondLeagueClubId` (league
 * WTO port, phase 2; SVW WTO § 7): a joint team's second club — the list and
 * the number stay the main club's (§ 7 (2) S. 2 / 4); in a division whose
 * rules do not allow joint teams (`allowJointTeams`) it is the class-i block
 * SQUAD_JOINT_TEAM_NOT_ALLOWED. Absent = kept while the main club stays.
 */
export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/teams/[teamId]/club",
  { ns: "common" },
  async (request, { id, teamId }) => {
    const { session, tournament } = authed(await requireTournamentAccess(id));
    const body = await parseBody(request, teamClubSchema, { ns: "common", key: "validationFailed" });
    const tL = await getTranslations("leagueApi");
    const refuse = (status: number, key: string, params?: Record<string, string | number>): never =>
      exit(NextResponse.json({ error: tL(key, params) }, { status }));

    const division = await db.tournament.findUnique({ where: { id }, select: { type: true, leagueSquadRules: true } });
    if (!division || !isLeagueDivisionType(division.type)) refuse(400, "notATeamTournament");
    const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });

    const updated = await db.$transaction(async (tx) => {
      // The team row first: two assignments of the same number meet here,
      // and the season's other teams are read after it.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Team" WHERE "id" = ${teamId} AND "tournamentId" = ${id} FOR UPDATE`;
      if (locked.length === 0) refuse(404, "teamNotFound");
      const before = await tx.team.findUnique({
        where: { id: teamId },
        select: { name: true, leagueClubId: true, secondLeagueClubId: true, clubTeamNumber: true, clubAdminsDelegated: true },
      });
      const secondLeagueClubId =
        body.secondLeagueClubId !== undefined
          ? body.secondLeagueClubId
          : body.leagueClubId !== null && body.leagueClubId === (before?.leagueClubId ?? null)
            ? (before?.secondLeagueClubId ?? null)
            : null;

      // The club's row, locked whenever a club is named: it serializes the
      // number assignments across the season's divisions, and a club DELETE
      // (which counts the club's teams under the same lock) either waits for
      // this link and refuses, or ran first and the club is gone here (404,
      // not a foreign-key 500).
      if (body.leagueClubId) {
        await tx.$queryRaw`SELECT "id" FROM "LeagueClub" WHERE "id" = ${body.leagueClubId} FOR UPDATE`;
      }
      const club = body.leagueClubId
        ? await tx.leagueClub.findUnique({ where: { id: body.leagueClubId }, select: { id: true, name: true, shortName: true } })
        : null;
      if (body.leagueClubId && !club) refuse(404, "clubNotFound");
      // The joint team's second club: locked and read like the main club.
      if (secondLeagueClubId) {
        await tx.$queryRaw`SELECT "id" FROM "LeagueClub" WHERE "id" = ${secondLeagueClubId} FOR UPDATE`;
      }
      const secondClub = secondLeagueClubId
        ? await tx.leagueClub.findUnique({ where: { id: secondLeagueClubId }, select: { id: true, name: true, shortName: true } })
        : null;
      if (secondLeagueClubId && !secondClub) refuse(404, "clubNotFound");
      if (secondClub && secondClub.id !== before?.secondLeagueClubId && !readDivisionSquadRules(division!.leagueSquadRules).allowJointTeams) {
        const answer = pickBlockToAnswer([jointTeamBlock(before?.name ?? teamId)], acks);
        if (answer) blocked(answer, id);
      }
      if (club && body.clubTeamNumber) {
        const conflict = clubTeamNumberConflict(await loadSeasonClubTeams(tx, id), {
          teamId,
          leagueClubId: club.id,
          clubTeamNumber: body.clubTeamNumber,
        });
        if (conflict) {
          const holder = await tx.team.findUnique({ where: { id: conflict.teamId }, select: { name: true } });
          refuse(409, "clubTeamNumberTaken", {
            club: clubTeamDisplayName(club, body.clubTeamNumber),
            team: holder?.name ?? conflict.teamId,
          });
        }
      }

      const beforeLink = { leagueClubId: before?.leagueClubId ?? null, clubAdminsDelegated: before?.clubAdminsDelegated ?? false };
      const delegated = delegationAfter(beforeLink, body);
      const team = await tx.team.update({
        where: { id: teamId },
        data: { leagueClubId: body.leagueClubId, secondLeagueClubId, clubTeamNumber: body.clubTeamNumber, clubAdminsDelegated: delegated },
        select: { id: true, name: true, leagueClubId: true, secondLeagueClubId: true, clubTeamNumber: true, clubAdminsDelegated: true },
      });
      const revokedClubAdminGrants = delegationEnds(beforeLink, team)
        ? await revokeClubSideGrants(tx, { teamId, tournamentId: id, ownerId: tournament.createdById, now: new Date() })
        : { officials: 0, invitations: 0 };
      await logAudit(
        {
          tournamentId: tournament.id,
          actor: userActor(session),
          type: "TEAM_UPDATED",
          entity: { type: "team", id: teamId },
          before: {
            leagueClubId: before?.leagueClubId ?? null,
            secondLeagueClubId: before?.secondLeagueClubId ?? null,
            clubTeamNumber: before?.clubTeamNumber ?? null,
            clubAdminsDelegated: beforeLink.clubAdminsDelegated,
          },
          after: {
            leagueClubId: team.leagueClubId,
            secondLeagueClubId: team.secondLeagueClubId,
            clubTeamNumber: team.clubTeamNumber,
            clubAdminsDelegated: team.clubAdminsDelegated,
          },
          ...(revokedClubAdminGrants.officials + revokedClubAdminGrants.invitations > 0 ? { meta: { revokedClubAdminGrants } } : {}),
        },
        tx,
      );
      return { ...team, club, secondClub, revokedClubAdminGrants };
    });
    return NextResponse.json(updated);
  },
);
