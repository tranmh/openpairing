import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { ackSearchParams } from "@/lib/blocks/acks";
import { db } from "@/lib/db";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { reportDecisionSchema } from "@/lib/player-reports/rules";
import { isEncounterGame, listReports, loadReportedGame, settleReport } from "@/lib/player-reports/store";
import { enterIndividualResults, enterTeamResults } from "../../rounds/[roundNumber]/_actions/enter-results";

type Params = { id: string; reportId: string };

/**
 * The arbiter's answer. `confirm`: with the result of the running game
 * (needed for a cancelled one), entered like any other. `undo`: the report
 * does not count; a result entered with it is taken back. A withdrawn player
 * is reinstated with the player route first.
 */
export const PATCH = route<Params>("PATCH /api/tournaments/[id]/player-reports/[reportId]", { ns: "common" }, async (request, { id, reportId }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, reportDecisionSchema, { ns: "apiError", key: "invalidData" });
  const t = await getTranslations("apiError");
  const report = await db.playerReport.findFirst({ where: { id: reportId, tournamentId: id }, include: { player: { select: { active: true } } } });
  if (!report) return NextResponse.json({ error: t("notFound") }, { status: 404 });
  if (report.status === "REVOKED" || (report.status === "DONE" && body.action === "confirm")) return NextResponse.json({ error: t("reportHandled") }, { status: 409 });
  if (report.kind === "WITHDRAW" && body.action === "undo" && !report.player.active) return NextResponse.json({ error: t("reportStillWithdrawn") }, { status: 409 });

  const game = report.gameId ? await loadReportedGame(id, report.gameId) : null;
  const encounter = game ? await isEncounterGame(game) : false;
  const result = body.action === "confirm" ? body.result : report.kind === "CANCEL" && report.status === "DONE" && game?.decided && !encounter ? ("NOT_PLAYED" as const) : undefined;
  if (body.action === "confirm" && report.kind === "CANCEL" && !result && !encounter && !game?.decided) return NextResponse.json({ error: t("reportNeedsResult") }, { status: 400 });
  if (result) {
    const round = game && (await db.round.findUnique({ where: { tournamentId_roundNumber: { tournamentId: id, roundNumber: game.round } }, include: { pairings: true } }));
    if (!game || !round) return NextResponse.json({ error: t("reportGameOver") }, { status: 409 });
    if (round.status === "COMPLETED") return NextResponse.json({ error: (await getTranslations("tournamentApi"))("roundAlreadyCompleted") }, { status: 409 });
    if (body.action === "confirm" && game.decided) return NextResponse.json({ error: t("reportGameOver") }, { status: 409 });
    const ctx = { id, roundNumber: game.round, session, tApi: await getTranslations("tournamentApi"), round };
    const tournament = await db.tournament.findUnique({ where: { id }, select: { type: true, ...KO_GAMES_SELECT, leagueLineups: true, ...ENCOUNTER_SELECT } });
    const answer = game.team
      ? await enterTeamResults(ctx, { boardResults: [{ boardPairingId: game.id, result }] }, { lineupDivision: tournament !== null && isLineupDivision(tournament) })
      : await enterIndividualResults(ctx, tournament, { results: [{ pairingId: game.id, result }] }, ackSearchParams(request));
    if (!answer.ok) return answer;
  }
  await settleReport(id, reportId, body.action === "confirm" ? "DONE" : "REVOKED", session.user.name ?? "");
  return NextResponse.json(await listReports(id));
});
