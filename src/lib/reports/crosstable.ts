// src/lib/reports/crosstable.ts
import { formatResultCompact } from "./format";
import { encounterScoreFor } from "@/lib/encounter/display";
import { rowHasDeduction } from "@/lib/league/table-notes";

export interface CrosstableCell {
  results: { score: string; roundNumber: number }[];
}

export interface CrosstableRow {
  playerId: string;
  name: string;
  rating: number;
  rank: number;
  score: number;
  cells: (CrosstableCell | null)[];
}

interface StandingsPlayer {
  playerId: string;
  name: string;
  rating: number;
  rank: number;
  score: number;
}

interface RoundPairings {
  roundNumber: number;
  pairings: {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
    /** The single games of a Swiss encounter: the cell shows their score ("2:1"). */
    encounterResults?: unknown;
  }[];
}

export function buildCrosstableMatrix(
  players: StandingsPlayer[],
  rounds: RoundPairings[],
): CrosstableRow[] {
  const playerIndex = new Map<string, number>();
  players.forEach((p, i) => playerIndex.set(p.playerId, i));

  const rows: CrosstableRow[] = players.map((p) => ({
    playerId: p.playerId,
    name: p.name,
    rating: p.rating,
    rank: p.rank,
    score: p.score,
    cells: players.map((_, j) =>
      j === playerIndex.get(p.playerId) ? null : { results: [] },
    ),
  }));

  for (const round of rounds) {
    for (const pairing of round.pairings) {
      if (!pairing.blackPlayerId) continue;

      const whiteIdx = playerIndex.get(pairing.whitePlayerId);
      const blackIdx = playerIndex.get(pairing.blackPlayerId);
      if (whiteIdx === undefined || blackIdx === undefined) continue;

      const whiteCell = rows[whiteIdx].cells[blackIdx];
      if (whiteCell) {
        whiteCell.results.push({
          score: encounterScoreFor(pairing, true) ?? formatResultCompact(pairing.result, "white"),
          roundNumber: round.roundNumber,
        });
      }

      const blackCell = rows[blackIdx].cells[whiteIdx];
      if (blackCell) {
        blackCell.results.push({
          score: encounterScoreFor(pairing, false) ?? formatResultCompact(pairing.result, "black"),
          roundNumber: round.roundNumber,
        });
      }
    }
  }

  return rows;
}

// Team crosstable types and builder
export interface TeamCrosstableCell {
  /**
   * `struck`: a match of a withdrawn team struck by the league regulation
   * (`loadStruckTeamIds`): shown, marked, counted by nothing.
   */
  results: { homeScore: number; awayScore: number; roundNumber: number; struck?: boolean }[];
}

export interface TeamCrosstableRow {
  teamId: string;
  name: string;
  rank: number;
  matchPoints: number;
  gamePoints: number;
  /**
   * The totals carry a league deduction (a `TeamPenalty`, the § 15 (6)
   * deduction; Phase 2b review finding 12): the cells do not — the row is
   * marked and the table's footnotes name it (`leagueTableNotes`).
   */
  deducted?: true;
  cells: (TeamCrosstableCell | null)[];
}

interface TeamStandingsEntry {
  teamId: string;
  name: string;
  rank: number;
  matchPoints: number;
  gamePoints: number;
  penalty?: { matchPoints: number; boardPoints: number };
  forfeitDeduction?: number;
}

interface TeamRoundPairings {
  roundNumber: number;
  teamPairings: {
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    struck?: boolean;
  }[];
}

export function buildTeamCrosstableMatrix(
  teams: TeamStandingsEntry[],
  rounds: TeamRoundPairings[],
): TeamCrosstableRow[] {
  const teamIndex = new Map<string, number>();
  teams.forEach((t, i) => teamIndex.set(t.teamId, i));

  const rows: TeamCrosstableRow[] = teams.map((t) => ({
    teamId: t.teamId,
    name: t.name,
    rank: t.rank,
    matchPoints: t.matchPoints,
    gamePoints: t.gamePoints,
    ...(rowHasDeduction(t) ? { deducted: true as const } : {}),
    cells: teams.map((_, j) =>
      j === teamIndex.get(t.teamId) ? null : { results: [] },
    ),
  }));

  for (const round of rounds) {
    for (const tp of round.teamPairings) {
      if (!tp.awayTeamId) continue;

      const homeIdx = teamIndex.get(tp.homeTeamId);
      const awayIdx = teamIndex.get(tp.awayTeamId);
      if (homeIdx === undefined || awayIdx === undefined) continue;

      const homeCell = rows[homeIdx].cells[awayIdx];
      if (homeCell) {
        homeCell.results.push({
          homeScore: tp.homeScore,
          awayScore: tp.awayScore,
          roundNumber: round.roundNumber,
          ...(tp.struck ? { struck: true } : {}),
        });
      }

      const awayCell = rows[awayIdx].cells[homeIdx];
      if (awayCell) {
        awayCell.results.push({
          homeScore: tp.awayScore,
          awayScore: tp.homeScore,
          roundNumber: round.roundNumber,
          ...(tp.struck ? { struck: true } : {}),
        });
      }
    }
  }

  return rows;
}

/** Whether any result of the team crosstable is struck (the legend is shown then). */
export function teamCrosstableHasStruck(rows: readonly TeamCrosstableRow[]): boolean {
  return rows.some((r) => r.cells.some((c) => c?.results.some((x) => x.struck)));
}

/** One result of a team crosstable cell as text: "3-1"; a struck one in parentheses, "(3-1)". */
export function formatTeamCrosstableResult(
  r: { homeScore: number; awayScore: number; struck?: boolean },
  formatScore: (n: number) => string,
): string {
  const text = `${formatScore(r.homeScore)}-${formatScore(r.awayScore)}`;
  return r.struck ? `(${text})` : text;
}
