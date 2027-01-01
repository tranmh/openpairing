/**
 * The group tables of a WAM whose groups play a knockout each: the places of
 * the group's bracket (`buildBracketRanking`) with the points of the games
 * played, no tiebreaks. The rounds are the stored ones, all groups in one
 * bracket; every group ends in the last round, so the places are read from the
 * shared depth (from the first round: `koTotalRounds` belongs to a later stage
 * once one is appended). Pure.
 */
import { buildBracketRanking, individualBracketRounds } from "@/lib/knockout/bracket-ranking";
import type { StandingsRow } from "@/lib/tiebreak/types";
import { groupKoRounds, seatedSizes } from "./group-bracket";
import { groupWamPlayers } from "./group-order";
import type { WamStandingsResult } from "./wam-calculator";

interface Player {
  id: string;
  name: string;
  active: boolean;
  ratingNational: number;
  startingRank: number;
  group: string | null;
}

export function groupKnockoutStandings(
  players: readonly Player[],
  dbRounds: Parameters<typeof individualBracketRounds>[0],
): WamStandingsResult {
  const rounds = individualBracketRounds(dbRounds);
  const withdrawn = new Set(players.filter((p) => !p.active).map((p) => p.id));
  const labelled = groupWamPlayers([...players]);
  const first = rounds.find((r) => r.koBracketType === "WINNER" && r.koRoundIndex === 0 && r.koTiebreakStage === null);
  const koTotalRounds = groupKoRounds(seatedSizes(first?.games.flatMap((g) => [g.a, g.b]) ?? null, labelled.map((g) => ({ playerIds: g.members.map((m) => m.id) }))));
  const groups = labelled.map(({ label, members }) => {
    const ids = new Set(members.map((m) => m.id));
    const own = rounds.map((r) => ({ ...r, games: r.games.filter((g) => ids.has(g.a)) }));
    const places = new Map(
      buildBracketRanking({ rounds: own, koTotalRounds, doubleElimination: false, grandFinalMode: null, withdrawn }).map((e) => [e.playerId, e.rank]),
    );
    const score = new Map<string, number>();
    for (const g of own.flatMap((r) => r.games)) {
      if (g.b === null) continue;
      score.set(g.a, (score.get(g.a) ?? 0) + g.aScore);
      score.set(g.b, (score.get(g.b) ?? 0) + g.bScore);
    }
    // Nobody is behind anybody before the first round; who never came into the bracket is last.
    const last = places.size > 0 ? members.length : 1;
    const rows: StandingsRow[] = members
      .map((p) => ({
        rank: places.get(p.id) ?? last,
        playerId: p.id,
        name: p.name,
        rating: p.ratingNational,
        currentRating: p.ratingNational,
        startingRank: p.startingRank,
        score: score.get(p.id) ?? 0,
        tiebreaks: [],
        ...(p.active ? {} : { withdrawn: true }),
      }))
      .sort((a, b) => a.rank - b.rank || b.score - a.score || a.startingRank - b.startingRank);
    const heads = own.filter((r) => r.koBracketType !== "THIRD_PLACE" && r.koTiebreakStage === null && r.games.some((g) => g.b !== null));
    return {
      groupName: label,
      playerCount: members.length,
      totalRounds: Math.max(heads.length, groupKoRounds([members.length])),
      completedRounds: heads.length,
      standings: { rows, tiebreakColumns: [], ratingPreviewOrder: "DWZ_FIRST" as const },
    };
  });
  return {
    groups,
    ungrouped: players.filter((p) => !p.group).sort((a, b) => a.startingRank - b.startingRank).map((p) => ({ playerId: p.id, active: p.active })),
  };
}
