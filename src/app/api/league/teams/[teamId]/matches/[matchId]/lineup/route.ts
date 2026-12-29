import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { afterCaptainLineup, lineupRefusal, requireLineupDivision, submitLineupTx } from "@/lib/league/lineup-route";
import { findMatchRound } from "@/lib/league/match-facts-apply";
import { leagueNotFound } from "@/lib/league/match-facts-route";
import { sideOfTeam } from "@/lib/league/match-report-apply";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { lineupSubmitSchema } from "@/lib/validations/lineup";

type Params = { teamId: string; matchId: string };

/**
 * A captain / deputy submits the team's lineup for a match (Phase 5; the
 * Phase 4 rules of the director's lineup PUT, `submitLineupTx`). The captain
 * accepts no rule violation; what a class-i one does is the division's
 * violation mode (league WTO port, phase 4): WARN (the WTO default) builds
 * the boards and stores the breaches as findings, HOLD stores the lineup
 * with the blocks open (`openBlocks`, no boards built) for the director, who
 * resubmits it accepting them. Either way the directors are mailed. A
 * class-ii one and a player on no list of the club refuse (409). The answer
 * names the open blocks and the findings (rule, board).
 */
export const PUT = route<Params>("PUT /api/league/teams/[teamId]/matches/[matchId]/lineup", { ns: "common" }, async (request, { teamId, matchId }) => {
  const { session, team, user } = authed(await requireTeamOfficialAccess(teamId));
  const division = await requireLineupDivision(team.tournamentId);
  const located = await findMatchRound(db, division.id, matchId);
  if (!located) return leagueNotFound("matchNotFound");
  const sides = await db.teamPairing.findUniqueOrThrow({ where: { id: matchId }, select: { homeTeamId: true, awayTeamId: true } });
  const side = sideOfTeam(sides, teamId);
  if (!side) return leagueNotFound("matchNotFound");
  if (sides.awayTeamId === null) return lineupRefusal("lineupMatchIsBye");
  const body = await parseBody(request, lineupSubmitSchema, { ns: "common", key: "validationFailed" });
  const now = new Date();
  const sideKey = side === "HOME" ? "home" : "away";

  const result = await db.$transaction(async (tx) => {
    const submitted = await submitLineupTx(tx, {
      tournamentId: division.id,
      division,
      matchId,
      roundId: located.roundId,
      side: sideKey,
      entries: body.entries,
      submitter: { kind: "teamOfficial" },
      submittedById: user.id,
      now,
    });
    const { ctx, openBlocks, findings, written } = submitted;
    await logAudit(
      {
        tournamentId: division.id,
        actor: userActor(session),
        type: "TEAM_UPDATED",
        entity: { type: "team", id: teamId },
        before: { lineup: ctx.lineups[sideKey]?.entries.map((e) => ({ board: e.board, name: e.name })) ?? null },
        after: { lineup: written.entries.map((e) => ({ board: e.board, name: e.name })) },
        meta: {
          lineup: sideKey,
          teamPairingId: matchId,
          roundNumber: ctx.match.round.roundNumber,
          boardsBuilt: written.boardsBuilt,
          openBlocks,
          // League WTO port, phase 4: the rules a WARN lineup breaks (codes only; never public).
          findings: findings.map((f) => f.rule),
          byTeamOfficial: true,
        },
      },
      tx,
    );
    return { submitted, answer: { boardsBuilt: written.boardsBuilt, openBlocks, findings: findings.map((f) => ({ rule: f.rule, board: f.board })) } };
  }, ROUND_WRITE_TX);
  afterCaptainLineup(division, result.submitted, await getLocale());
  return NextResponse.json(result.answer);
});
