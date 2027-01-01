import { db } from "@/lib/db";
import { encounterScoreOf } from "./shared";
import { isTeamTournament, isTeamSystem } from "@/lib/tournament-types";
import type { KioskLatestResultsSnapshot } from "./types";
import { fetchTournamentMeta, now } from "./shared";
import { loadKioskStages } from "./stage-pipeline";
import { loadPublicResultView } from "@/lib/league/report-display-load";
import { matchResultMarks } from "@/lib/league/report-display";
import { AWAITING_APPROVAL_STATUSES } from "@/lib/league/match-decided";

export async function getLatestResultsSnapshot(
  tournamentId: string,
  limit = 20,
): Promise<KioskLatestResultsSnapshot> {
  const t = await fetchTournamentMeta(tournamentId);
  const pipeline = await loadKioskStages(tournamentId);
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
  // The latest-results feed is deliberately NOT stage-scoped: it is a chronological
  // ticker of "what was just entered", and a result from the qualifier that lands
  // while the bracket runs is exactly the kind of thing a spectator wants to see.
  // Each entry keeps its (global) round number, and the pipeline is carried so the
  // view can name the stage in the header.
  const isTeam = pipeline.activeStage
    ? isTeamSystem(pipeline.activeStage.pairingSystem)
    : isTeamTournament(t.type);

  if (isTeam) {
    // BoardPairing has no updatedAt; the closest "result entered" signal is on
    // TeamPairing — surface match-level entries (Round X • Home 2.5-1.5 Away).
    // Filter by round status + presence of any played board so we don't drop
    // finalized 0-0 matches (e.g. all boards DOUBLE_FORFEIT with
    // TeamPairing.isForfeit=false).
    // Team leagues (final review): a division that holds captain results back
    // leaves them out in the query, so `take` counts the entries shown.
    const holds = (await db.tournament.findUnique({ where: { id: tournamentId }, select: { leagueReleaseResults: true } }))?.leagueReleaseResults === false;
    const teamMatches = await db.teamPairing.findMany({
      where: {
        round: {
          tournamentId,
          status: { in: ["IN_PROGRESS", "COMPLETED"] },
        },
        ...(holds ? { reportStatus: { notIn: [...AWAITING_APPROVAL_STATUSES] } } : {}),
        // A bye match (no away team) is no result; a board without an
        // opponent (a bye board, a board the short team could not staff) is
        // decided from the pairing on, so it alone does not put the match on
        // the ticker.
        awayTeamId: { not: null },
        OR: [
          { isForfeit: true },
          { boardPairings: { some: { result: { not: "NOT_PLAYED" }, blackPlayerId: { not: null } } } },
        ],
      },
      // Newest first (finding 102). The rows of one result entry are written one by one in
      // request order, each with its own clock reading, so two of them share a millisecond only
      // sometimes: a tie is broken the way the clock would have ordered them — the later round,
      // then the later match, then `id` — so the order (and which N are shown) is defined and the
      // same whether or not the clock ticked between two rows.
      orderBy: [{ updatedAt: "desc" }, { round: { roundNumber: "desc" } }, { matchNumber: "desc" }, { id: "desc" }],
      take: safeLimit,
      include: {
        homeTeam: { select: { name: true } },
        awayTeam: { select: { name: true } },
        round: { select: { roundNumber: true } },
      },
    });
    // Team leagues, Phase 5 review M1: a captain's result the division does
    // not release before approval is not on the (public) ticker; one awaiting
    // approval otherwise is marked "unconfirmed".
    const view = await loadPublicResultView(tournamentId, teamMatches);
    const entries = [];
    for (const tp of teamMatches) {
      const { report } = matchResultMarks({ reportStatus: tp.reportStatus }, view);
      if (report === "held") continue;
      entries.push({
        pairingId: tp.id,
        kind: "team-match" as const,
        roundNumber: tp.round.roundNumber,
        homeTeamName: tp.homeTeam.name,
        awayTeamName: tp.awayTeam?.name ?? null,
        homeScore: tp.homeScore,
        awayScore: tp.awayScore,
        updatedAt: tp.updatedAt.toISOString(),
        ...(report ? { report } : {}),
      });
    }
    return {
      tournamentName: t.name,
      tournamentType: t.type,
      entries,
      updatedAt: now(),
      ...pipeline.context,
    };
  }

  const pairings = await db.pairing.findMany({
    where: {
      result: { not: "NOT_PLAYED" },
      // The ticker shows games played or decided between two players: a bye
      // carries its result from the moment the round is paired, so it is no
      // "result just entered".
      blackPlayerId: { not: null },
      round: { tournamentId },
    },
    // Newest first (finding 102). A result PATCH writes its games one by one in request order
    // (`applyIndividualResults`), each with its own clock reading: two games share a millisecond
    // only sometimes. A tie is broken the way the clock would have ordered them — the later round,
    // then the later board, then `id` — so the order (and which N are shown) is defined and does
    // not depend on whether the clock ticked between two rows.
    orderBy: [{ updatedAt: "desc" }, { round: { roundNumber: "desc" } }, { boardNumber: "desc" }, { id: "desc" }],
    take: safeLimit,
    include: {
      whitePlayer: { select: { name: true } },
      blackPlayer: { select: { name: true } },
      round: { select: { roundNumber: true } },
    },
  });

  return {
    tournamentName: t.name,
    tournamentType: t.type,
    entries: pairings.map((p) => ({
      pairingId: p.id,
      kind: "individual" as const,
      roundNumber: p.round.roundNumber,
      boardNumber: p.boardNumber,
      whitePlayerName: p.whitePlayer.name,
      blackPlayerName: p.blackPlayer?.name ?? null,
      result: p.result,
      ...encounterScoreOf(p),
      updatedAt: p.updatedAt.toISOString(),
    })),
    updatedAt: now(),
    ...pipeline.context,
  };
}
