// src/lib/reports/knockout-progress.ts
//
// Progress table (Fortschrittstabelle) of a bracket: KNOCKOUT (single
// elimination, double elimination with either grand-final mode),
// KNOCKOUT_TEAM, and a KNOCKOUT / KNOCKOUT_TEAM / PLACEMENT_BRACKET stage of a
// pipeline (follow-up F-C3).
//
// The score-table progress (`progress.ts`) has one column per round and a
// running score; a bracket has neither: a round can hold several games of one
// match (best of n), a level match goes on in tiebreak sub-rounds, double
// elimination plays a winner and a loser bracket side by side, and the ranking
// is the bracket's. So this table has
//
//   - one column per bracket round, its tiebreak sub-rounds folded in
//     (`bracketMatchChains`, the ranking's grouping), labelled by its bracket
//     position (Final, Semi-final, …; Winners R n / Losers R n, Grand final,
//     Reset, Third place, Placement round n);
//   - one row per entrant of the bracket, ordered and ranked by the bracket
//     ranking the caller passes (`loadBracketRanks`, the standings' ranks);
//   - per cell: the opponent's row number, the colour of a single game, the
//     result of a single game or the match score of several, the tiebreak
//     score, and whether the match was won, lost or is still open
//     (`matchOutcomes`, the ranking's rule: a level match the arbiter decided
//     counts as won by the player picked). A bye is "+"; a round without the
//     entrant (eliminated, or playing in the other bracket) is empty.
//
// Pure: the loader is `knockout-progress-data.ts`.
import {
  bracketMatchChains,
  bracketWinnerRounds,
  matchOutcomes,
  type BracketGame,
  type BracketRound,
} from "@/lib/knockout/bracket-ranking";
import { buildKoRoundLabel } from "@/lib/knockout/round-label";
import type { KoTranslator } from "@/lib/knockout/ranking";
import { isForfeit } from "@/lib/tiebreak/score";
import type { GameResult } from "@/generated/prisma/client";
import { formatResultCompact } from "./format";
import { formatProgressPoints } from "./progress";

/** A stored game of a bracket round; individual games carry their result. */
export interface KnockoutProgressGame extends BracketGame {
  /** The `GameResult` of an individual game (absent for a team match). */
  result?: string;
}

export interface KnockoutProgressRoundInput extends Omit<BracketRound, "games"> {
  games: KnockoutProgressGame[];
}

export interface KnockoutProgressEntrant {
  /** Player id, or team id for a team bracket. */
  id: string;
  name: string;
  withdrawn?: boolean;
}

export interface KnockoutProgressInput {
  /** Every entrant, in starting-rank order (the order within a shared rank). */
  entrants: readonly KnockoutProgressEntrant[];
  /** The bracket rounds to show (completed ones), tiebreak sub-rounds included. */
  rounds: readonly KnockoutProgressRoundInput[];
  /** Bracket rank per entrant (`loadBracketRanks`). */
  ranks: ReadonlyMap<string, number>;
  team: boolean;
  /** `Tournament.koTotalRounds` of a single-stage knockout; null: derived from the rounds. */
  koTotalRounds?: number | null;
  /** `koBracketFormat` is DOUBLE_ELIMINATION; loser-bracket / grand-final rounds imply it. */
  doubleElimination?: boolean;
}

export interface KnockoutProgressColumn {
  /** The classical round's number (the column's key). */
  roundNumber: number;
  /** Every round folded into this column: the classical round, then its tiebreak sub-rounds. */
  roundNumbers: number[];
  koBracketType: string | null;
  koRoundIndex: number | null;
}

export type KnockoutProgressOutcome = "won" | "lost" | "open";

export interface KnockoutProgressCell {
  roundNumber: number;
  /** `match` — played (or forfeited) against an opponent; `bye`; `absent` — not in this round. */
  kind: "match" | "bye" | "absent";
  opponentId: string | null;
  /** 1-based row of the opponent in this table. */
  opponentPosition: number | null;
  /** Games of the match played in the classical round (not counting games left unplayed). */
  games: number;
  /** Colour of a single individual game; null for several games, a team match, a bye. */
  color: "white" | "black" | null;
  /** Result symbol of a single individual game ("1", "½", "0", "+", "-"); "" otherwise. */
  result: string;
  /** Points (games, or board points of a team match) of the classical round. */
  score: number;
  opponentScore: number;
  /** Points of the tiebreak sub-rounds; null without tiebreak games. */
  tiebreakScore: number | null;
  opponentTiebreakScore: number | null;
  /** Null for a bye or an absent round. */
  outcome: KnockoutProgressOutcome | null;
}

export interface KnockoutProgressRow {
  /** 1-based row number; cells name opponents by it. */
  position: number;
  entrantId: string;
  name: string;
  /** Bracket rank (shared by entrants out in the same band). */
  rank: number;
  withdrawn?: boolean;
  cells: KnockoutProgressCell[];
}

export interface KnockoutProgressTable {
  team: boolean;
  doubleElimination: boolean;
  /** Rounds of the winner bracket (the "Final" / "Semi-final" labels count from it). */
  winnerRounds: number;
  columns: KnockoutProgressColumn[];
  rows: KnockoutProgressRow[];
}

const BRACKET_ROUND_TYPES = new Set([
  "WINNER",
  "LOSER",
  "THIRD_PLACE",
  "GRAND_FINAL",
  "GRAND_FINAL_RESET",
  "PLACEMENT",
]);

const DOUBLE_ONLY = new Set(["LOSER", "GRAND_FINAL", "GRAND_FINAL_RESET"]);

function isBracketRound(round: KnockoutProgressRoundInput): boolean {
  return round.games.length > 0 && (round.koBracketType === null || BRACKET_ROUND_TYPES.has(round.koBracketType));
}

export function buildKnockoutProgressTable(input: KnockoutProgressInput): KnockoutProgressTable {
  const rounds = input.rounds.filter(isBracketRound);
  const chains = bracketMatchChains(rounds) as KnockoutProgressRoundInput[][];
  const doubleElimination =
    (input.doubleElimination ?? false) || rounds.some((r) => r.koBracketType !== null && DOUBLE_ONLY.has(r.koBracketType));
  // A round without its bracket index (an old or hand-made round) counts by
  // its place among the rounds of its bracket, as the bracket view does.
  const seenOfType = new Map<string, number>();
  const columns: KnockoutProgressColumn[] = chains.map((chain) => {
    const type = chain[0].koBracketType ?? "WINNER";
    const nth = seenOfType.get(type) ?? 0;
    seenOfType.set(type, nth + 1);
    return {
      roundNumber: chain[0].roundNumber,
      roundNumbers: chain.map((r) => r.roundNumber),
      koBracketType: chain[0].koBracketType,
      koRoundIndex: chain[0].koRoundIndex ?? nth,
    };
  });

  // Rows: every entrant ranked or seen in a game, by rank, then starting order.
  const seen = new Set<string>();
  for (const r of rounds) {
    for (const g of r.games) {
      seen.add(g.a);
      if (g.b !== null) seen.add(g.b);
    }
  }
  const order = new Map(input.entrants.map((e, i) => [e.id, i]));
  const known = new Map(input.entrants.map((e) => [e.id, e]));
  const ids = [...new Set([...input.entrants.map((e) => e.id), ...seen])].filter(
    (id) => input.ranks.has(id) || seen.has(id),
  );
  const ranked = ids.filter((id) => input.ranks.has(id)).length;
  const rankOf = (id: string) => input.ranks.get(id) ?? ranked + 1;
  ids.sort((x, y) => rankOf(x) - rankOf(y) || (order.get(x) ?? Infinity) - (order.get(y) ?? Infinity));
  const position = new Map(ids.map((id, i) => [id, i + 1]));

  const outcomes = chains.map((chain) => matchOutcomes(chain));
  const rows: KnockoutProgressRow[] = ids.map((id, i) => {
    const entrant = known.get(id);
    return {
      position: i + 1,
      entrantId: id,
      name: entrant?.name ?? id,
      rank: rankOf(id),
      ...(entrant?.withdrawn ? { withdrawn: true } : {}),
      cells: chains.map((chain, c) => cellOf(id, chain, outcomes[c], position, input.team)),
    };
  });

  return {
    team: input.team,
    doubleElimination,
    winnerRounds: bracketWinnerRounds(rounds, input.koTotalRounds ?? null),
    columns,
    rows,
  };
}

function cellOf(
  id: string,
  chain: KnockoutProgressRoundInput[],
  outcomes: ReturnType<typeof matchOutcomes>,
  position: ReadonlyMap<string, number>,
  team: boolean,
): KnockoutProgressCell {
  const roundNumber = chain[0].roundNumber;
  const empty: KnockoutProgressCell = {
    roundNumber,
    kind: "absent",
    opponentId: null,
    opponentPosition: null,
    games: 0,
    color: null,
    result: "",
    score: 0,
    opponentScore: 0,
    tiebreakScore: null,
    opponentTiebreakScore: null,
    outcome: null,
  };
  const match = outcomes.find((m) => m.a === id || m.b === id);
  if (!match) {
    const bye = chain.some((r) => r.games.some((g) => g.a === id && g.b === null));
    return bye ? { ...empty, kind: "bye", result: "+" } : empty;
  }

  const opponentId = match.a === id ? match.b : match.a;
  const mine = (g: KnockoutProgressGame) => g.b !== null && (g.a === id || g.b === id) && (g.a === opponentId || g.b === opponentId);
  const tally = (rounds: KnockoutProgressRoundInput[]) => {
    let own = 0;
    let opp = 0;
    const played: { game: KnockoutProgressGame; white: boolean }[] = [];
    for (const r of rounds) {
      for (const g of r.games) {
        if (!mine(g)) continue;
        const white = g.a === id;
        own += white ? g.aScore : g.bScore;
        opp += white ? g.bScore : g.aScore;
        if (g.open === 0) played.push({ game: g, white });
      }
    }
    return { own, opp, played };
  };
  const classical = tally(chain.filter((r) => r.koTiebreakStage === null));
  const tiebreakRounds = chain.filter((r) => r.koTiebreakStage !== null);
  const tiebreak = tiebreakRounds.length > 0 ? tally(tiebreakRounds) : null;
  const hasTiebreakGames = tiebreak !== null && tiebreak.played.length > 0;

  let color: KnockoutProgressCell["color"] = null;
  let result = "";
  if (!team && classical.played.length === 1) {
    const { game, white } = classical.played[0];
    const perspective = white ? "white" : "black";
    result = formatResultCompact(game.result ?? "", perspective);
    // A forfeit has no colour: no game was played.
    color = isForfeit((game.result ?? "") as GameResult) ? null : perspective;
  }

  return {
    roundNumber,
    kind: "match",
    opponentId,
    opponentPosition: position.get(opponentId) ?? null,
    games: classical.played.length,
    color,
    result,
    score: classical.own,
    opponentScore: classical.opp,
    tiebreakScore: hasTiebreakGames ? tiebreak!.own : null,
    opponentTiebreakScore: hasTiebreakGames ? tiebreak!.opp : null,
    outcome: match.winner === null ? "open" : match.winner === id ? "won" : "lost",
  };
}

export interface KnockoutProgressLabels {
  white: string;
  black: string;
  /** "TB 1½–½": the tiebreak score. */
  tiebreak: (own: string, opponent: string) => string;
}

/**
 * Cell text: "5w1" (a single game: opponent row 5, white, won), "5+" (won by
 * forfeit), "5 1½–½" (a match of several games, or a team match: the score),
 * then " TB 1–0" for tiebreak games; "+" for a bye, "" when not in the round.
 */
export function formatKnockoutProgressCell(cell: KnockoutProgressCell, labels: KnockoutProgressLabels): string {
  if (cell.kind === "absent") return "";
  if (cell.kind === "bye") return "+";
  const opp = cell.opponentPosition === null ? "" : String(cell.opponentPosition);
  let text: string;
  if (cell.result !== "") {
    const letter = cell.color === "white" ? labels.white : cell.color === "black" ? labels.black : "";
    text = `${opp}${letter}${cell.result}`;
  } else if (cell.games === 0 && cell.tiebreakScore === null) {
    text = opp;
  } else {
    text = `${opp} ${formatProgressPoints(cell.score)}–${formatProgressPoints(cell.opponentScore)}`.trim();
  }
  if (cell.tiebreakScore !== null && cell.opponentTiebreakScore !== null) {
    text += ` ${labels.tiebreak(formatProgressPoints(cell.tiebreakScore), formatProgressPoints(cell.opponentTiebreakScore))}`;
  }
  return text;
}

/**
 * A column's header: single elimination by its distance from the final
 * (Final, Semi-final, …); double elimination "Winners R n" / "Losers R n";
 * Grand final, Reset, Third place, Placement round n as the bracket view names
 * them. `knockout` resolves `knockout.*` keys, `reports` `reports.*` keys.
 */
export function knockoutProgressColumnLabel(
  column: KnockoutProgressColumn,
  table: Pick<KnockoutProgressTable, "doubleElimination" | "winnerRounds">,
  t: { knockout: KoTranslator; reports: KoTranslator },
): string {
  const n = (column.koRoundIndex ?? 0) + 1;
  if (table.doubleElimination && (column.koBracketType === "WINNER" || column.koBracketType === null)) {
    return t.reports("progressKoWinnerRound", { n });
  }
  if (column.koBracketType === "LOSER") return t.reports("progressKoLoserRound", { n });
  return buildKoRoundLabel(
    { koBracketType: column.koBracketType, koRoundIndex: column.koRoundIndex, koTiebreakStage: null },
    table.winnerRounds,
    t.knockout,
  );
}
