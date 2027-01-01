// src/lib/reports/progress.ts
//
// Progress table ("Fortschrittstabelle", SwissChess-style): one row per entrant
// in standings order, one column per completed round. Each cell names the
// opponent by their row position in THIS table, the colour and the result, plus
// the running score after that round.
//
// The running score is folded with the exact rules of the standings engine
// (`buildContext` / `buildTeamContext`), so the last cumulative of every row
// equals the standings total — the tests pin that against both contexts —
// except a league division's deductions (penalties, § 15 (6)): they are in
// the totals, not in a round, so the row is marked and the notes name them.
import { rowHasDeduction, type LeagueTableNote } from "@/lib/league/table-notes";
import type { GameResult, PairingsAccordingTo } from "@/generated/prisma/client";
import { formatResultCompact, formatScore } from "./format";
import { isForfeit } from "@/lib/tiebreak/score";
import { rowPoints } from "@/lib/tiebreak/round-points";
import type { EncounterConfig } from "@/lib/encounter/config";
import { encounterScoreFor } from "@/lib/encounter/display";
import {
  creditsUnplayed,
  teamMatchCredits,
  teamMatchUnplayed,
  teamUnplayedCreditCutoffs,
  unplayedCreditCutoffs,
  type TeamCreditMatch,
} from "@/lib/tiebreak/withdrawal";
import { computeTeamScore } from "@/lib/pairing/converter";
import { teamScoringRule } from "@/lib/team/bye-points";

// ─── Individual ────────────────────────────────────────────────────────────

export interface ProgressPlayerInput {
  playerId: string;
  name: string;
  rating?: number;
  rank: number;
  score: number;
  /**
   * Withdrawn player — byes / forfeits after the withdrawal credit nothing
   * (`tiebreak/withdrawal.ts`, the rule `buildContext` applies).
   */
  withdrawn?: boolean;
  /**
   * Manual points adjustment; the running score starts from it, so each cell
   * equals the standings score after that round (the standings of any round
   * include the adjustment). The progressive-score tiebreak counts it once
   * instead (`tiebreak/progressive.ts`): a sum of running scores, not a table
   * of them. Both agree after the last round.
   */
  pointsAdd?: number | null;
}

export interface ProgressRoundInput {
  roundNumber: number;
  /** Written with a whole schedule (`isScheduledRound`); absent = paired on its own. */
  scheduled?: boolean;
  /** A round of encounters (`RoundData.encounter`): scored by `ProgressOptions.encounter`. */
  encounter?: boolean;
  /** The weight of the round's section (`RoundData.weight`). */
  weight?: number;
  pairings: readonly {
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: GameResult | string;
    encounterResults?: unknown;
  }[];
}

/**
 * - `game`    — a played game (or NOT_PLAYED against a named opponent)
 * - `forfeit` — forfeit win/loss or double forfeit against a named opponent
 * - `bye`     — no opponent (full / half / zero-point bye)
 * - `absent`  — no pairing at all in this round
 */
export type ProgressCellKind = "game" | "forfeit" | "bye" | "absent";

export interface ProgressCell {
  roundNumber: number;
  kind: ProgressCellKind;
  opponentId: string | null;
  /** 1-based row position of the opponent in this table; null when off-table. */
  opponentPosition: number | null;
  /** Colour played; null for byes and empty rounds. */
  color: "white" | "black" | null;
  /** Compact result symbol ("1", "½", "0", "+", "-", or "" when absent); an encounter's score "(2:1)". */
  result: string;
  /** Points credited this round on the tournament's scoring scale. */
  points: number;
  /** Running score after this round (incl. pointsAdd). */
  cumulative: number;
}

export interface ProgressRow {
  /** 1-based row number; cells reference opponents by this. */
  position: number;
  playerId: string;
  name: string;
  rating: number;
  /** Standings rank (may be shared between tied players). */
  rank: number;
  /** Standings total. */
  score: number;
  withdrawn?: boolean;
  cells: ProgressCell[];
}

export interface ProgressTable {
  roundNumbers: number[];
  rows: ProgressRow[];
}

export interface ProgressOptions {
  pairingsAccordingTo?: PairingsAccordingTo | null;
  /** Several games per Swiss round (docs/plans/swiss-encounters.md). */
  encounter?: EncounterConfig | null;
  /**
   * Withdrawn player → last round whose byes / forfeits count, as the
   * standings used them (`resolveCreditCutoffs`). Absent: derived from `rounds`.
   */
  creditCutoffs?: ReadonlyMap<string, number>;
}

/** Bye symbols: SwissChess notation — "+" spielfrei, "½" half-point bye, "-" zero-point bye. */
const BYE_SYMBOL: Record<string, string> = {
  BYE: "+",
  HALF_POINT_BYE: "½",
  ZERO_POINT_BYE: "-",
};

export function buildProgressTable(
  players: ProgressPlayerInput[],
  rounds: ProgressRoundInput[],
  options: ProgressOptions = {},
): ProgressTable {
  const scale = { pairingsAccordingTo: options.pairingsAccordingTo, encounter: options.encounter ?? undefined };
  const sortedRounds = [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);
  const creditCutoffs =
    options.creditCutoffs ??
    unplayedCreditCutoffs(
      players.filter((p) => p.withdrawn).map((p) => p.playerId),
      sortedRounds,
    );
  const roundNumbers = sortedRounds.map((r) => r.roundNumber);

  const position = new Map<string, number>();
  players.forEach((p, i) => position.set(p.playerId, i + 1));

  const rows: ProgressRow[] = players.map((p, i) => ({
    position: i + 1,
    playerId: p.playerId,
    name: p.name,
    rating: p.rating ?? 0,
    rank: p.rank,
    score: p.score,
    ...(p.withdrawn ? { withdrawn: true } : {}),
    cells: [],
  }));

  rows.forEach((row, i) => {
    const input = players[i];
    let cumulative = input.pointsAdd ?? 0;

    for (const round of sortedRounds) {
      const pairing = round.pairings.find(
        (pr) => pr.whitePlayerId === row.playerId || pr.blackPlayerId === row.playerId,
      );

      if (!pairing) {
        row.cells.push({
          roundNumber: round.roundNumber,
          kind: "absent",
          opponentId: null,
          opponentPosition: null,
          color: null,
          result: "",
          points: 0,
          cumulative,
        });
        continue;
      }

      const result = pairing.result as GameResult;
      const isWhite = pairing.whitePlayerId === row.playerId;
      const opponentId = isWhite ? pairing.blackPlayerId : pairing.whitePlayerId;

      // Same credit rule as buildContext: a withdrawn player keeps every game
      // and the byes / forfeits before the withdrawal, none after it.
      const raw = rowPoints(scale, round, { ...pairing, result }, isWhite);
      const cutoff = input.withdrawn ? creditCutoffs.get(row.playerId) : undefined;
      const points = creditsUnplayed(result, round.roundNumber, cutoff) ? raw : 0;
      cumulative += points;

      if (opponentId === null) {
        row.cells.push({
          roundNumber: round.roundNumber,
          kind: "bye",
          opponentId: null,
          opponentPosition: null,
          color: null,
          result: BYE_SYMBOL[result] ?? formatResultCompact(result, "white"),
          points,
          cumulative,
        });
        continue;
      }

      const forfeitLike = isForfeit(result) || result === "NOT_PLAYED";
      const perspective = isWhite ? "white" : "black";
      const encounterScore = encounterScoreFor(pairing, isWhite);
      row.cells.push({
        roundNumber: round.roundNumber,
        kind: forfeitLike ? "forfeit" : "game",
        opponentId,
        opponentPosition: position.get(opponentId) ?? null,
        color: perspective,
        result:
          result === "NOT_PLAYED" ? "-" : encounterScore ? `(${encounterScore})` : formatResultCompact(result, perspective),
        points,
        cumulative,
      });
    }
  });

  return { roundNumbers, rows };
}

export interface ProgressColorLabels {
  white: string;
  black: string;
}

/**
 * Cell text, e.g. "12w1", "5s½", "3+" (forfeit win vs. #3), "+" (bye), "" (absent).
 * Forfeits omit the colour — no game was played, so no colour counts.
 */
export function formatProgressCell(cell: ProgressCell, colors: ProgressColorLabels): string {
  const opp = cell.opponentPosition === null ? "" : String(cell.opponentPosition);
  switch (cell.kind) {
    case "absent":
      return "";
    case "bye":
      return cell.result;
    case "forfeit":
      return `${opp}${cell.result}`;
    case "game": {
      const letter = cell.color === "black" ? colors.black : colors.white;
      return `${opp}${letter}${cell.result}`;
    }
  }
}

/**
 * Points with the ½ glyph ("2½", "½", "3"); other fractions fall back to decimals.
 * Deliberately not reports/format formatScore, which renders "2.5".
 */
export function formatProgressPoints(value: number): string {
  const whole = Math.trunc(value);
  const frac = Math.abs(value - whole);
  if (frac === 0) return String(whole);
  if (Math.abs(frac - 0.5) < 1e-9) {
    const sign = value < 0 ? "-" : "";
    const abs = Math.abs(whole);
    return `${sign}${abs === 0 ? "" : abs}½`;
  }
  return Number.isInteger(value * 10) ? formatScore(value) : String(Number(value.toFixed(2)));
}

// ─── Team ──────────────────────────────────────────────────────────────────

export interface TeamProgressInput {
  teamId: string;
  name: string;
  rank: number;
  matchPoints: number;
  gamePoints: number;
  /**
   * Withdrawn team — a bye / match not come to after the withdrawal credits
   * nothing (`tiebreak/withdrawal.ts`, the rule `buildTeamContext` applies).
   */
  withdrawn?: boolean;
  /** The standings row's league deductions (its totals carry them, the cells do not). */
  penalty?: { matchPoints: number; boardPoints: number };
  forfeitDeduction?: number;
}

export interface TeamProgressRoundInput {
  roundNumber: number;
  /** Written with a whole schedule (`isScheduledRound`); absent = paired on its own. */
  scheduled?: boolean;
  /** `boardPairings` (results only) tell whether a team came to a match (`teamMatchUnplayed`). */
  teamPairings: readonly TeamCreditMatch[];
}

export interface TeamProgressSettings {
  pairingsAccordingTo: PairingsAccordingTo;
  matchPointsForBye: number;
  pointsForBye: number;
  boardCount: number;
  /** A league division's scoring (Phase 2b; `TeamScoringSettings`): the rule the standings score by. */
  leagueMatchPointsWin?: number | null;
  leagueMatchPointsDraw?: number | null;
  leagueMatchPointsLoss?: number | null;
  leagueMatchPointsForfeitLoss?: number | null;
  leagueOutcomeHalfBoards?: boolean | null;
  /**
   * Withdrawn team → last round whose bye / match not come to counts, as the
   * standings used them (`resolveTeamCreditCutoffs`). Absent: derived from `rounds`.
   */
  creditCutoffs?: ReadonlyMap<string, number>;
  /**
   * Withdrawn teams whose matches are struck (`loadStruckTeamIds`, the league
   * regulation option the standings apply): their matches and byes, and their
   * opponents' matches against them, are shown struck and credit nothing.
   */
  struckTeamIds?: ReadonlySet<string>;
}

export type TeamProgressCellKind = "match" | "bye" | "absent";

export interface TeamProgressCell {
  roundNumber: number;
  kind: TeamProgressCellKind;
  opponentId: string | null;
  opponentPosition: number | null;
  /** Board (game) points this team scored this round. */
  gamePoints: number;
  opponentGamePoints: number;
  /** Match points credited this round. */
  matchPoints: number;
  cumulativeMatchPoints: number;
  cumulativeGamePoints: number;
  /** A struck match or bye (`struckTeamIds`): shown, counted by nothing. */
  struck?: boolean;
}

export interface TeamProgressRow {
  position: number;
  teamId: string;
  name: string;
  rank: number;
  matchPoints: number;
  gamePoints: number;
  /** Withdrawn team: rendered like a withdrawn player's row (name muted). */
  withdrawn?: boolean;
  /**
   * The totals carry a league deduction (Phase 2b review finding 12): the
   * cumulative cells count the matches only — the row is marked and the
   * footnotes (`TeamProgressTable.notes`) name the deduction.
   */
  deducted?: true;
  cells: TeamProgressCell[];
}

export interface TeamProgressTable {
  roundNumbers: number[];
  rows: TeamProgressRow[];
  /** A league division's footnotes (`leagueTableNotes`); absent without any. */
  notes?: LeagueTableNote[];
}

export function buildTeamProgressTable(
  teams: TeamProgressInput[],
  rounds: TeamProgressRoundInput[],
  settings: TeamProgressSettings,
): TeamProgressTable {
  const sortedRounds = [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);
  const roundNumbers = sortedRounds.map((r) => r.roundNumber);
  const creditCutoffs =
    settings.creditCutoffs ??
    teamUnplayedCreditCutoffs(
      teams.filter((t) => t.withdrawn).map((t) => t.teamId),
      sortedRounds,
    );

  const position = new Map<string, number>();
  teams.forEach((t, i) => position.set(t.teamId, i + 1));
  // The division's scoring rule, the one the standings score by.
  const scoring = teamScoringRule(settings);

  const rows: TeamProgressRow[] = teams.map((t, i) => {
    let mp = 0;
    let gp = 0;
    const cells: TeamProgressCell[] = [];
    // Same credit rule as buildTeamContext: a withdrawn team keeps every match
    // it came to and the byes before the withdrawal, none after it.
    const cutoff = t.withdrawn ? creditCutoffs.get(t.teamId) : undefined;

    for (const round of sortedRounds) {
      const tp = round.teamPairings.find(
        (p) => p.homeTeamId === t.teamId || p.awayTeamId === t.teamId,
      );

      if (!tp) {
        cells.push({
          roundNumber: round.roundNumber,
          kind: "absent",
          opponentId: null,
          opponentPosition: null,
          gamePoints: 0,
          opponentGamePoints: 0,
          matchPoints: 0,
          cumulativeMatchPoints: mp,
          cumulativeGamePoints: gp,
        });
        continue;
      }

      const struck =
        settings.struckTeamIds !== undefined &&
        (settings.struckTeamIds.has(tp.homeTeamId) || (tp.awayTeamId !== null && settings.struckTeamIds.has(tp.awayTeamId)));
      const credited = !struck && teamMatchCredits(tp, t.teamId, round.roundNumber, cutoff);
      const struckMark = struck ? { struck: true as const } : {};

      if (tp.awayTeamId === null) {
        // Bye — mirrors buildTeamContext; a bye that credits nothing still shows.
        const byeMp = credited ? settings.matchPointsForBye : 0;
        const byeGp = credited ? settings.pointsForBye * settings.boardCount : 0;
        mp += byeMp;
        gp += byeGp;
        cells.push({
          roundNumber: round.roundNumber,
          kind: "bye",
          opponentId: null,
          opponentPosition: null,
          gamePoints: byeGp,
          opponentGamePoints: 0,
          matchPoints: byeMp,
          cumulativeMatchPoints: mp,
          cumulativeGamePoints: gp,
          ...struckMark,
        });
        continue;
      }

      const isHome = tp.homeTeamId === t.teamId;
      const own = isHome ? tp.homeScore : tp.awayScore;
      const opp = isHome ? tp.awayScore : tp.homeScore;
      const opponentId = isHome ? tp.awayTeamId : tp.homeTeamId;
      // The cell shows the match's board points; the credit may be none.
      const roundMp = credited ? computeTeamScore(own, opp, scoring, { forfeited: teamMatchUnplayed(tp, t.teamId) }) : 0;
      mp += roundMp;
      gp += credited ? own : 0;
      cells.push({
        roundNumber: round.roundNumber,
        kind: "match",
        opponentId,
        opponentPosition: position.get(opponentId) ?? null,
        gamePoints: own,
        opponentGamePoints: opp,
        matchPoints: roundMp,
        cumulativeMatchPoints: mp,
        cumulativeGamePoints: gp,
        ...struckMark,
      });
    }

    return {
      position: i + 1,
      teamId: t.teamId,
      name: t.name,
      rank: t.rank,
      matchPoints: t.matchPoints,
      gamePoints: t.gamePoints,
      ...(t.withdrawn ? { withdrawn: true } : {}),
      ...(rowHasDeduction(t) ? { deducted: true as const } : {}),
      cells,
    };
  });

  return { roundNumbers, rows };
}

/**
 * Team cell text: "<opponent position> <board points>", "+" for a bye, "" when
 * absent; a struck match or bye in parentheses ("(3 4)"), as the crosstable
 * prints it.
 */
export function formatTeamProgressCell(cell: TeamProgressCell): string {
  const text = teamProgressCellText(cell);
  return cell.struck && text ? `(${text})` : text;
}

function teamProgressCellText(cell: TeamProgressCell): string {
  switch (cell.kind) {
    case "absent":
      return "";
    case "bye":
      return "+";
    case "match": {
      const opp = cell.opponentPosition === null ? "" : `${cell.opponentPosition} `;
      return `${opp}${formatProgressPoints(cell.gamePoints)}`;
    }
  }
}

/** Whether any cell of the team progress table is struck (the legend is shown then). */
export function teamProgressHasStruck(table: TeamProgressTable): boolean {
  return table.rows.some((r) => r.cells.some((c) => c.struck));
}
