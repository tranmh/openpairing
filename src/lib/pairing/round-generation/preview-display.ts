import { db } from "@/lib/db";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { tableScores } from "@/lib/encounter/pairing-input";
import { cumulativeDisplayScores, cumulativeTeamDisplayScores } from "@/lib/pairing/board-order";
import type { TeamScoringRule } from "@/lib/team/bye-points";
import type { GenerationPlan, PlannedPairing } from "./plan";

/** A participant as the pairing tables show it (the round GET's player shape). */
export interface PreviewPlayer {
  id: string;
  name: string;
  title: string | null;
  ratingNational: number;
  ratingInternational: number;
  startingRank: number;
}

export interface PreviewTeam {
  id: string;
  name: string;
  shortName: string | null;
}

/** One game row, shaped like a pairing of the round GET (`PairingData`), with a synthetic id. */
export interface PreviewPairing {
  id: string;
  boardNumber: number;
  result: string;
  isManual: boolean;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  whitePlayer: PreviewPlayer;
  blackPlayer: PreviewPlayer | null;
}

export interface PreviewTeamPairing {
  id: string;
  homeTeam: PreviewTeam;
  awayTeam: PreviewTeam | null;
  homeScore: number;
  awayScore: number;
  isManual: boolean;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  boardPairings: PreviewPairing[];
}

export interface PreviewRound {
  roundNumber: number;
  wamPhase: string | null;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  pairings: PreviewPairing[];
  teamPairings: PreviewTeamPairing[];
}

export interface PreviewDisplay {
  rounds: PreviewRound[];
  /** playerId → points before the (first) previewed round. */
  scoresBefore: Record<string, number>;
  /** teamId → match points before the (first) previewed round. */
  teamScoresBefore: Record<string, number>;
}

const UNKNOWN_PLAYER: Omit<PreviewPlayer, "id"> = {
  name: "?",
  title: null,
  ratingNational: 0,
  ratingInternational: 0,
  startingRank: 0,
};

/**
 * The plan as the pairing tables show it (docs/plans/arbiter-flexibility.md,
 * Phase 5): every planned round with its games — names, ratings, starting
 * ranks — or team matches with their boards, and the points every
 * participant takes into the round. Reads only. `teamByeScore`: what a team
 * bye counts in the team points before the round (`teamByeEngineScore`, as
 * the generator's seating order; default 1).
 */
export async function buildPreviewDisplay(
  tournamentId: string,
  plan: GenerationPlan,
  teamByeScore: number = 1,
  /** The division's scoring rule (its "buli" outcome), as the generator's seating order reads it. */
  teamRule?: TeamScoringRule | null,
): Promise<PreviewDisplay> {
  const players = await db.player.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      title: true,
      ratingNational: true,
      ratingInternational: true,
      startingRank: true,
    },
  });
  const teams = await db.team.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    select: { id: true, name: true, shortName: true },
  });
  const earlier = await db.round.findMany({
    where: { tournamentId, roundNumber: { lt: plan.nextRoundNumber }, status: { not: "PENDING" } },
    orderBy: { roundNumber: "asc" },
    select: {
      roundNumber: true,
      pairingSystem: true,
      pairings: { select: { whitePlayerId: true, blackPlayerId: true, result: true, encounterResults: true } },
      teamPairings: { select: { homeTeamId: true, awayTeamId: true, homeScore: true, awayScore: true } },
    },
  });

  const playerById = new Map(players.map((p) => [p.id, p]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const playerOf = (id: string): PreviewPlayer => {
    const p = playerById.get(id);
    return p ? { ...p, title: p.title ?? null } : { id, ...UNKNOWN_PLAYER };
  };
  const teamOf = (id: string): PreviewTeam => teamById.get(id) ?? { id, name: "?", shortName: null };

  const row = (prefix: string, p: PlannedPairing, index: number): PreviewPairing => ({
    id: `${prefix}-${index + 1}`,
    boardNumber: p.boardNumber,
    result: p.result,
    isManual: p.isManual ?? false,
    koBracketSlot: p.koBracketSlot ?? null,
    koMatchNumber: p.koMatchNumber ?? null,
    whitePlayer: playerOf(p.whitePlayerId),
    blackPlayer: p.blackPlayerId === null ? null : playerOf(p.blackPlayerId),
  });

  const rounds = plan.rounds.map((r): PreviewRound => ({
    roundNumber: r.roundNumber,
    wamPhase: r.fields.wamPhase ?? null,
    koBracketType: r.fields.koBracketType ?? null,
    koRoundIndex: r.fields.koRoundIndex ?? null,
    koTiebreakStage: r.fields.koTiebreakStage ?? null,
    koParentRoundNumber: r.fields.koParentRoundNumber ?? null,
    pairings: r.pairings.map((p, i) => row(`preview-${r.roundNumber}`, p, i)),
    teamPairings: r.teamMatches.map((m, i) => ({
      id: `preview-${r.roundNumber}-m${i + 1}`,
      homeTeam: teamOf(m.homeTeamId),
      awayTeam: m.awayTeamId === null ? null : teamOf(m.awayTeamId),
      homeScore: m.homeScore ?? 0,
      awayScore: m.awayScore ?? 0,
      isManual: m.isManual ?? false,
      koBracketSlot: m.koBracketSlot ?? null,
      koMatchNumber: m.koMatchNumber ?? null,
      boardPairings: m.boards.map((b, j) => row(`preview-${r.roundNumber}-m${i + 1}`, b, j)),
    })),
  }));

  // Encounters, weighted sections: the table points the round is paired by.
  const tournament = earlier.some((r) => r.pairings.length > 0)
    ? await db.tournament.findUnique({ where: { id: tournamentId }, select: { type: true, roundPhases: true, ...ENCOUNTER_SELECT } })
    : null;
  const scores = (tournament && tableScores(tournament, earlier, Math.max(...earlier.map((r) => r.roundNumber)) + 1)) ?? cumulativeDisplayScores(earlier);
  const scoresBefore: Record<string, number> = Object.fromEntries(players.map((p) => [p.id, 0]));
  for (const [id, points] of scores) {
    if (id in scoresBefore) scoresBefore[id] = points;
  }
  const teamScoresBefore: Record<string, number> = Object.fromEntries(
    cumulativeTeamDisplayScores(earlier, teams.map((t) => t.id), teamByeScore, teamRule),
  );

  return { rounds, scoresBefore, teamScoresBefore };
}
