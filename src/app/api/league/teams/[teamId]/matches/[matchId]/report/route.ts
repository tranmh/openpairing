import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTeamOfficialAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { actingRole } from "@/lib/league/captain-view";
import { findMatchRound } from "@/lib/league/match-facts-apply";
import { leagueNotFound } from "@/lib/league/match-facts-route";
import { afterReport, backupBeforeOverride, captainReportTx, requireReportDivision } from "@/lib/league/match-report-route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { captainReportSchema } from "@/lib/validations/match-report";

type Params = { teamId: string; matchId: string };

/**
 * A team official's report step on a match (docs/plans/team-leagues.md,
 * Phase 5; the rules: src/lib/league/match-report.ts):
 * - `enter` `{ results }`: the board results (every board), written through
 *   the result entry; the report ENTERED for the own side, flagged late after
 *   the entry window; the other team's officials get a mail;
 * - `confirm`: the other side's entry agreed (CONFIRMED);
 * - `dispute` `{ reason, boards }`: disagreed, with the claimed result per
 *   board (`ResultDispute` rows; DISPUTED) — the table keeps the entered
 *   results until the director decides.
 * Refusals: 403 REPORT_ROLE (a mail recipient), 409 with the code otherwise.
 */
export const POST = route<Params>("POST /api/league/teams/[teamId]/matches/[matchId]/report", { ns: "common" }, async (request, { teamId, matchId }) => {
  const { session, team, user, roles } = authed(await requireTeamOfficialAccess(teamId, { roles: ["CAPTAIN", "DEPUTY", "MAIL_RECIPIENT"] }));
  const division = await requireReportDivision(team.tournamentId);
  const located = await findMatchRound(db, division.id, matchId);
  if (!located) return leagueNotFound("matchNotFound");
  const body = await parseBody(request, captainReportSchema, { ns: "common", key: "validationFailed" });
  const round = await db.round.findUniqueOrThrow({ where: { id: located.roundId }, select: { roundNumber: true } });
  // A captain's override is only the correction of the own unconfirmed entry: no auto-backup (review m14).
  const overridesBefore = body.action === "enter" ? await backupBeforeOverride(division.id, round.roundNumber, matchId, body.results, { backup: false }) : 0;
  const now = new Date();

  const outcome = await db.$transaction(
    (tx) =>
      captainReportTx(tx, {
        division,
        matchId,
        roundId: located.roundId,
        teamId,
        role: actingRole(roles),
        userId: user.id,
        actor: userActor(session),
        body,
        overridesBefore,
        now,
      }),
    ROUND_WRITE_TX,
  );
  await afterReport(division, outcome, { captainEntry: body.action === "enter", locale: await getLocale() });
  return NextResponse.json({ status: outcome.after, late: outcome.late, score: outcome.score });
});
