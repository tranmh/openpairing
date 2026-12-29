import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { userActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { findMatchRound } from "@/lib/league/match-facts-apply";
import { leagueNotFound } from "@/lib/league/match-facts-route";
import { loadReportTrail, readReportMatch, reportJson, reportUserNames } from "@/lib/league/match-report-apply";
import { afterReport, backupBeforeOverride, directorReportTx, requireReportDivision } from "@/lib/league/match-report-route";
import { loadMatchFindingsJson, loadMatchSanctionOptions } from "@/lib/league/report-findings";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { directorReportSchema } from "@/lib/validations/match-report";

type Params = { id: string; matchId: string };

/**
 * A match's report as the director sees it (Phase 5): status, who entered /
 * confirmed / approved and when, the late flag, the boards with their
 * official score, the captains' disputes and the trail. The mutation guard
 * (Phase 5 review M5): the captains' dispute texts and the names of who
 * reported, confirmed and approved are the director's, like the disputes
 * list and the audit log — a READ_ONLY arbiter (any arbiter account) gets 403.
 * League WTO port, phase 4: also the report mode and both lineups' findings
 * (rule, board, the name the lineup shows; accepted or open; a § 15 (3)
 * sanction applied or lifted), and per side the sanction those findings call
 * for (`sanctions`: kind, boards, whether it stands).
 */
export const GET = route<Params>("GET /api/tournaments/[id]/team-matches/[matchId]/report", { ns: "common" }, async (_request, { id, matchId }) => {
  authed(await requireTournamentAccess(id));
  const division = await requireReportDivision(id);
  const match = await readReportMatch(db, division.id, matchId);
  if (!match) return leagueNotFound("matchNotFound");
  const [names, trail, disputes, findings, sanctions] = await Promise.all([
    reportUserNames(db, match),
    loadReportTrail(db, division.id, matchId),
    db.resultDispute.findMany({
      where: { boardPairing: { teamPairingId: matchId }, raisedByUserId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, boardPairingId: true, claimedResult: true, reason: true, status: true, raisedBySide: true, resolution: true, createdAt: true },
    }),
    loadMatchFindingsJson(db, matchId),
    loadMatchSanctionOptions(db, division.id, matchId),
  ]);
  return NextResponse.json({
    report: reportJson(match, names),
    boards: match.boardPairings.map((b) => ({ id: b.id, boardNumber: b.boardNumber, result: b.result, officialResult: b.officialResult })),
    disputes: disputes.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() })),
    trail,
    // League WTO port, phase 4: the report mode and the lineups' rule findings.
    mode: division.leagueReportMode,
    findings,
    // The director's one-click sanctions per side (§ 15 (4) Satz 1 / § 15 (3) Satz 3).
    sanctions,
  });
});

/**
 * The director's report step (Phase 5): `approve` (with `results`: the
 * corrections, entered and approved at once; without: the report as it
 * stands, every board decided) or `official` (`boards`: the official score
 * of boards, null clears it; it counts for standings and team tiebreaks, the
 * result played stays for the DWZ export). Settles the captains' open
 * disputes of the match. League WTO port, phase 4: `sanction` (`side`,
 * `lift`): the official score one side's findings call for — § 15 (4) Satz 1
 * an ineligible player: every board lost by forfeit; § 15 (3) Satz 3 a wrong
 * order: the boards of the players nominated too low — or taken back; the
 * played results stay. Mutation guard (never READ_ONLY).
 */
export const POST = route<Params>("POST /api/tournaments/[id]/team-matches/[matchId]/report", { ns: "common" }, async (request, { id, matchId }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const division = await requireReportDivision(id);
  const located = await findMatchRound(db, id, matchId);
  if (!located) return leagueNotFound("matchNotFound");
  const body = await parseBody(request, directorReportSchema, { ns: "common", key: "validationFailed" });
  const round = await db.round.findUniqueOrThrow({ where: { id: located.roundId }, select: { roundNumber: true } });
  const corrections = body.action === "approve" ? (body.results ?? []) : [];
  const overridesBefore = await backupBeforeOverride(id, round.roundNumber, matchId, corrections, { backup: true });
  const outcome = await db.$transaction(
    (tx) =>
      directorReportTx(tx, {
        division,
        matchId,
        roundId: located.roundId,
        userId: session.user.id ?? null,
        actor: userActor(session),
        body,
        overridesBefore,
        now: new Date(),
      }),
    ROUND_WRITE_TX,
  );
  await afterReport(division, outcome, { captainEntry: false, locale: await getLocale() });
  return NextResponse.json({ status: outcome.after, score: outcome.score });
});
