/**
 * The one view of a knockout bracket's matches: the match table, the bracket
 * tree, the round list and the public bracket all draw it, so they never
 * disagree. Pure, browser-safe: rounds in, boxes out.
 *
 * A match is a classical bracket round's slot with every tiebreak sub-round
 * folded in (blitz, rapid, Armageddon). Decided by the rule the ranking and
 * the later-round guard use (`matchOutcomes`), scored as advancement scores
 * it: a drawn Armageddon is 1 for Black and ½ for White (the stored result
 * stays DRAW).
 *
 * `bracketSections` adds the rounds not paired yet: the winner bracket up to
 * its final as empty boxes, a decided match's winner already in the next one.
 * Double elimination: both brackets to the grand final (double-elim-view.ts).
 */
import type { KoTiebreakStage, TimeControlType } from "@/generated/prisma/client";
import { roundPoints, weightOf } from "@/lib/match-format/sections";
import {
  bracketMatchChains,
  bracketWinnerRounds,
  gamePoints,
  matchOutcomes,
  type BracketRound,
} from "./bracket-ranking";
import { doubleElimColumns } from "./double-elim-view";
import { lowerStarters } from "./split-start";

export interface MatchViewSide {
  id: string;
  name: string;
  /** Starting rank; 0 = none shown. */
  seed: number;
}

/** A stored game (a team match for KNOCKOUT_TEAM). */
export interface MatchViewGame {
  id: string;
  boardNumber: number;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  white: MatchViewSide | null;
  black: MatchViewSide | null;
  live?: boolean;
  /** The section of the match the game belongs to (docs/plans/match-formats.md); absent = one format, factor 1. */
  gameFormat?: TimeControlType | null;
  gameTimeControl?: string | null;
  gameWeight?: number | null;
  /** A team match: its board points and the boards still to play (then `result` is not read). */
  points?: { white: number; black: number; open: number };
}

export interface MatchViewRound extends Omit<BracketRound, "games"> {
  status: string;
  games: readonly MatchViewGame[];
}

/** One game of a match, from side A's point of view. */
export interface MatchCell {
  pairingId: string;
  roundNumber: number;
  /** Null for a regular game. */
  stage: KoTiebreakStage | null;
  aIsWhite: boolean;
  /** The stored result (white-relative). */
  result: string;
  /** The game's own format and time control; null in a match of one format. */
  format?: TimeControlType | null;
  timeControl?: string | null;
  /** The factor its points count with in the match score; absent = 1. */
  weight?: number;
  /** Points of the two sides, without the factor; null while the game is open. */
  a: number | null;
  b: number | null;
  /** The game was not played at the board. */
  forfeit: boolean;
  /** Still to play (a team match: some of its boards). */
  open: boolean;
}

/** Where the player of an open place comes from (double elimination). */
export interface MatchOrigin {
  outcome: "winner" | "loser";
  bracket: "WINNER" | "LOSER";
  /** The round of that bracket, from 1. */
  round: number;
  /** The match of the round, from the top; null = its only one. */
  match: number | null;
}

export interface MatchView {
  /** Unique in the bracket. */
  key: string;
  slot: number;
  /** The match's board; null for a bye and a match not paired yet. */
  board: number | null;
  a: MatchViewSide | null;
  b: MatchViewSide | null;
  /** Double elimination: where the players of sides still open come from. */
  from?: [MatchOrigin | null, MatchOrigin | null];
  /** The grand final's second match, played only if the lower bracket's player wins the first. */
  ifNeeded?: true;
  bye: boolean;
  /** Regular games, then the tiebreaks; games a decided match no longer needs are left out. */
  cells: MatchCell[];
  /** Match score; null before the first result (and for a bye). */
  totalA: number | null;
  totalB: number | null;
  winnerId: string | null;
  /** `level`: every game played, no winner yet (a tiebreak or the arbiter decides). */
  status: "empty" | "pending" | "running" | "level" | "decided";
  live: boolean;
  /** The classical round; null for a match not paired yet. */
  roundNumber: number | null;
}

const FORFEITS = new Set(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"]);

/** The points of one game, White then Black, as a match counts it. */
function pointsOf(g: MatchViewGame, stage: string | null): { white: number; black: number; open: number } {
  if (g.points) return g.points;
  if (g.black === null) return { white: 0, black: 0, open: 0 };
  const pts = gamePoints(g.result);
  return stage === "ARMAGEDDON" && pts.white === 0.5 && pts.black === 0.5 ? { white: 0.5, black: 1, open: 0 } : pts;
}

/** The rule of the tournament: every regular game is played, also once the match is decided (`koPlayAllGames`). */
export interface MatchRules {
  playAll?: boolean;
}

/** The matches of one match chain (the classical round first), in slot order. */
export function matchViews(chain: readonly MatchViewRound[], { playAll = false }: MatchRules = {}): MatchView[] {
  const head = chain[0];
  if (!head) return [];
  // The games left stay on show until the round is closed.
  const keepOpen = playAll && head.status !== "COMPLETED";
  const outcomes = new Map(matchOutcomes(toBracketRounds(chain)).map((m) => [m.slot, m]));

  const bySlot = new Map<string, MatchViewGame[]>();
  for (const g of head.games) {
    // A row without a slot is a match of its own, never merged into slot n.
    const key = g.koBracketSlot === null ? `board:${g.boardNumber}` : `slot:${g.koBracketSlot}`;
    bySlot.set(key, [...(bySlot.get(key) ?? []), g]);
  }

  // Matches of sections: the Armageddon names the winner, the weighted score stays as it was.
  const sectioned = head.games.some((g) => g.gameFormat != null);

  const views = [...bySlot.entries()].map(([key, games]): MatchView => {
    const sorted = [...games].sort(byGame);
    const first = sorted[0];
    const slot = first.koBracketSlot ?? first.boardNumber;
    const base = {
      key: `${head.roundNumber}:${key}`,
      slot,
      a: first.white,
      b: first.black,
      live: false,
      roundNumber: head.roundNumber,
    };
    if (first.black === null) {
      return { ...base, board: null, bye: true, cells: [], totalA: null, totalB: null, winnerId: first.white?.id ?? null, status: "decided" };
    }

    const aId = first.white?.id;
    const rows = [
      ...sorted.map((g) => ({ g, round: head })),
      ...(first.koBracketSlot === null
        ? []
        : chain.slice(1).flatMap((round) =>
            round.games.filter((g) => g.koBracketSlot === slot && g.black !== null).sort(byGame).map((g) => ({ g, round })),
          )),
    ];
    const cells = rows.map(({ g, round }): MatchCell => {
      const all = pointsOf(g, round.koTiebreakStage);
      // A team match under way shows its board points so far.
      const pts = all.open > 0 && all.white + all.black === 0 ? null : all;
      const aIsWhite = g.white?.id === aId;
      return {
        pairingId: g.id,
        roundNumber: round.roundNumber,
        stage: round.koTiebreakStage as KoTiebreakStage | null,
        aIsWhite,
        ...(round.koTiebreakStage === null && g.gameFormat ? { format: g.gameFormat, timeControl: g.gameTimeControl ?? null, weight: weightOf(g) } : {}),
        result: g.result,
        a: pts && (aIsWhite ? pts.white : pts.black),
        b: pts && (aIsWhite ? pts.black : pts.white),
        forfeit: g.points === undefined && FORFEITS.has(g.result),
        open: all.open > 0,
      };
    });

    const winnerId =
      first.koBracketSlot === null ? slotlessWinner(first) : (outcomes.get(slot)?.winner ?? null);
    const played = cells.filter((c) => c.a !== null);
    const counted = sectioned ? played.filter((c) => c.stage !== "ARMAGEDDON") : played;
    const open = cells.some((c) => c.open);
    return {
      ...base,
      board: Math.min(...sorted.map((g) => g.boardNumber)),
      bye: false,
      cells: winnerId === null ? cells : cells.filter((c) => c.a !== null || (keepOpen && c.stage === null)),
      totalA: played.length > 0 ? sum(counted.map((c) => c.a! * (c.weight ?? 1))) : null,
      totalB: played.length > 0 ? sum(counted.map((c) => c.b! * (c.weight ?? 1))) : null,
      winnerId,
      status: winnerId !== null ? "decided" : !open ? "level" : played.length > 0 ? "running" : "pending",
      live: rows.some(({ g }) => g.live === true),
    };
  });
  return views.sort((x, y) => x.slot - y.slot || x.key.localeCompare(y.key));
}

/**
 * The played games a changed result makes superfluous, in play order: a
 * regular game after the match is decided, a tiebreak game of a match that is
 * not level before it. `result` is the new result of `pairingId`. The arbiter
 * is asked before they are cleared.
 */
export function supersededGames(chain: readonly MatchViewRound[], pairingId: string, result: string, { playAll = false }: MatchRules = {}): { pairingId: string; roundNumber: number }[] {
  const changed = chain.map((r) => ({ ...r, games: r.games.map((g) => (g.id === pairingId ? { ...g, result } : g)) }));
  const slot = changed.flatMap((r) => r.games).find((g) => g.id === pairingId)?.koBracketSlot ?? null;
  if (slot === null) return [];
  const superseded: { pairingId: string; roundNumber: number }[] = [];
  // Judged on the match without the games already out.
  const out = new Set<string>();
  for (let depth = 0; depth < changed.length; depth++) {
    const own = changed[depth].games.filter((g) => g.koBracketSlot === slot).sort(byGame);
    own.forEach((g, i) => {
      if (g.id === pairingId || g.result === "NOT_PLAYED" || (playAll && depth === 0)) return;
      // The match as it stood before this game: before the whole stage for a tiebreak.
      const later = new Set([...out, ...(depth === 0 ? own.slice(i).map((x) => x.id) : [])]);
      const before = (depth === 0 ? changed.slice(0, 1) : changed.slice(0, depth)).map((r) => ({
        ...r,
        games: r.games.filter((x) => x.koBracketSlot === slot).map((x) => (later.has(x.id) ? { ...x, result: "NOT_PLAYED" } : x)),
      }));
      const status = matchViews(before)[0]?.status;
      if (depth === 0 ? status === "decided" : status !== "level") {
        out.add(g.id);
        superseded.push({ pairingId: g.id, roundNumber: changed[depth].roundNumber });
      }
    });
  }
  return superseded;
}

/** The one match of a 1-against-1 tournament (docs/plans/match-formats.md); null before it is paired. */
export function matchOfBracket(bracket: Pick<BracketView, "sections">): MatchView | null {
  return bracket.sections.flatMap((s) => s.columns.flatMap((c) => c.matches)).find((m) => m.roundNumber !== null) ?? null;
}

/** The game to enter next: the first open one; null when none is open. */
export function nextOpenCell(match: MatchView): MatchCell | null {
  return match.cells.find((c) => c.open) ?? null;
}

function byGame(x: MatchViewGame, y: MatchViewGame): number {
  return (x.koMatchNumber ?? 1) - (y.koMatchNumber ?? 1);
}

function sum(values: readonly number[]): number {
  return values.reduce((total, v) => roundPoints(total + v), 0);
}

/** A hand-made row without a slot decides itself. */
function slotlessWinner(g: MatchViewGame): string | null {
  const pts = gamePoints(g.result);
  if (pts.white === pts.black) return null;
  return (pts.white > pts.black ? g.white?.id : g.black?.id) ?? null;
}

export function toBracketRounds(rounds: readonly MatchViewRound[]): BracketRound[] {
  return rounds.map((r) => ({
    ...r,
    games: r.games.flatMap((g) => {
      if (g.white === null) return [];
      const pts = pointsOf(g, r.koTiebreakStage);
      const weight = weightOf(g);
      return [{ slot: g.koBracketSlot, matchNumber: g.koMatchNumber, a: g.white.id, b: g.black?.id ?? null, aScore: pts.white * weight, bScore: pts.black * weight, open: pts.open * weight }];
    }),
  }));
}

// ─── The bracket ────────────────────────────────────────

export interface BracketColumn {
  koBracketType: string;
  koRoundIndex: number;
  /** The classical round and its tiebreak sub-rounds; empty while not paired. */
  roundNumbers: number[];
  matches: MatchView[];
  /** Per match: the index of the box in the next column it leads to, or null. */
  next: (number | null)[];
}

export interface BracketSection {
  kind: "WINNER" | "LOSER" | "GRAND_FINAL" | "THIRD_PLACE";
  columns: BracketColumn[];
}

export interface BracketView {
  sections: BracketSection[];
  /** Rounds of the winner bracket (the labels Final, Semi-final, … count from it). */
  winnerRounds: number;
  /** Double elimination (one drawing for both brackets): the rounds of the loser bracket, 0 = not known yet. */
  double?: { loserRounds: number; splitStart: boolean };
}

const SECTION_OF: Record<string, BracketSection["kind"]> = {
  WINNER: "WINNER",
  LOSER: "LOSER",
  GRAND_FINAL: "GRAND_FINAL",
  GRAND_FINAL_RESET: "GRAND_FINAL",
  THIRD_PLACE: "THIRD_PLACE",
};

/** Every section of the bracket with its columns, the winner bracket completed with empty boxes. */
export function bracketView(
  rounds: readonly MatchViewRound[],
  options: {
    koTotalRounds: number | null;
    doubleElimination: boolean;
    grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET" | null;
    thirdPlaceMatch: boolean;
    /** Double elimination: `Tournament.koDropTogether`. */
    dropTogether?: boolean;
  } & MatchRules,
): BracketView {
  const byNumber = new Map(rounds.map((r) => [r.roundNumber, r]));
  const bracketRounds = toBracketRounds(rounds.filter((r) => (r.koBracketType ?? "WINNER") in SECTION_OF));
  const winnerRounds = bracketWinnerRounds(bracketRounds, options.koTotalRounds);

  const columns = bracketMatchChains(bracketRounds).map((chain): BracketColumn => {
    const own = chain.map((r) => byNumber.get(r.roundNumber)!);
    return {
      koBracketType: own[0].koBracketType ?? "WINNER",
      koRoundIndex: own[0].koRoundIndex ?? 0,
      roundNumbers: own.map((r) => r.roundNumber),
      matches: matchViews(own, options),
      next: [],
    };
  });
  const of = (kind: BracketSection["kind"]) => columns.filter((c) => SECTION_OF[c.koBracketType] === kind);

  const winner = of("WINNER");
  if (options.doubleElimination && winner.length > 0) {
    const whole = doubleElimColumns({ winner, loser: of("LOSER"), grandFinal: of("GRAND_FINAL") }, bracketRounds, options.grandFinalMode ?? null, options.dropTogether);
    const sections: BracketSection[] = [
      { kind: "WINNER", columns: whole.winner },
      { kind: "LOSER", columns: whole.loser },
      { kind: "GRAND_FINAL", columns: whole.grandFinal },
    ];
    return {
      sections: sections.filter((s) => s.columns.length > 0),
      winnerRounds: Math.max(winnerRounds, whole.winner.length),
      double: { loserRounds: whole.complete ? (whole.loser.at(-1)?.koRoundIndex ?? -1) + 1 : 0, splitStart: lowerStarters(bracketRounds).size > 0 },
    };
  }
  if (winner.length > 0) completeWinnerBracket(winner, winnerRounds);
  const loser = of("LOSER");
  const grandFinal = of("GRAND_FINAL");
  const third = of("THIRD_PLACE");
  if (options.thirdPlaceMatch && !options.doubleElimination && third.length === 0 && winner.length > 1) {
    const semis = winner[winner.length - 2].matches;
    if (semis.length === 2) {
      third.push(emptyColumn("THIRD_PLACE", 0, [emptyMatch("THIRD_PLACE", 0, 1, loserOf(semis[0]), loserOf(semis[1]))]));
    }
  }

  const sections: BracketSection[] = [
    { kind: "WINNER", columns: winner },
    { kind: "LOSER", columns: loser },
    { kind: "GRAND_FINAL", columns: grandFinal },
    { kind: "THIRD_PLACE", columns: third },
  ];
  for (const { columns: own } of sections) {
    own.forEach((column, i) => {
      column.next = column.matches.map((m, at) => leadsTo(m, at, own[i + 1]));
    });
  }
  return { sections: sections.filter((s) => s.columns.length > 0), winnerRounds };
}

/**
 * The bracket for the public page: the ids are numbers of this drawing only,
 * no row of the database. `players`: the sides keep their ids, which the
 * public tables link by too (a player's statistics); the games never.
 */
export function anonymousBracket(bracket: BracketView, players = false): BracketView {
  const names = new Map<string, string>();
  const alias = (id: string) => {
    if (!names.has(id)) names.set(id, String(names.size + 1));
    return names.get(id)!;
  };
  const entrant = (id: string) => (players ? id : alias(id));
  const side = (s: MatchViewSide | null) => s && { ...s, id: entrant(s.id) };
  return {
    ...bracket,
    sections: bracket.sections.map((section) => ({
      ...section,
      columns: section.columns.map((column) => ({
        ...column,
        matches: column.matches.map((m) => ({
          ...m,
          a: side(m.a),
          b: side(m.b),
          winnerId: m.winnerId && entrant(m.winnerId),
          cells: m.cells.map((c) => ({ ...c, pairingId: alias(c.pairingId) })),
        })),
      })),
    })),
  };
}

/** The winner bracket's rounds not paired yet: two boxes lead to one, decided winners filled in. */
function completeWinnerBracket(winner: BracketColumn[], winnerRounds: number) {
  while (winner.length < winnerRounds) {
    const prev = winner[winner.length - 1];
    if (prev.matches.length < 2) return;
    const index = prev.koRoundIndex + 1;
    const matches: MatchView[] = [];
    for (let i = 0; i < prev.matches.length; i += 2) {
      matches.push(emptyMatch("WINNER", index, i / 2 + 1, winnerOf(prev.matches[i]), winnerOf(prev.matches[i + 1])));
    }
    winner.push(emptyColumn("WINNER", index, matches));
  }
}

function emptyColumn(koBracketType: string, koRoundIndex: number, matches: MatchView[]): BracketColumn {
  return { koBracketType, koRoundIndex, roundNumbers: [], matches, next: [] };
}

function emptyMatch(type: string, index: number, slot: number, a: MatchViewSide | null, b: MatchViewSide | null): MatchView {
  return {
    key: `${type}:${index}:${slot}`,
    slot,
    board: null,
    a,
    b,
    bye: false,
    cells: [],
    totalA: null,
    totalB: null,
    winnerId: null,
    status: "empty",
    live: false,
    roundNumber: null,
  };
}

function winnerOf(m: MatchView | undefined): MatchViewSide | null {
  if (!m || m.winnerId === null) return null;
  return m.a?.id === m.winnerId ? m.a : m.b;
}

function loserOf(m: MatchView | undefined): MatchViewSide | null {
  if (!m || m.winnerId === null || m.bye) return null;
  return m.a?.id === m.winnerId ? m.b : m.a;
}

/**
 * The box a match leads to. A decided match: where its winner plays (a bracket
 * made by hand or a loser bracket may place them anywhere; nowhere = no line).
 * An open one: two neighbours lead to one box, where the columns halve.
 */
function leadsTo(m: MatchView, at: number, next: BracketColumn | undefined): number | null {
  if (!next) return null;
  if (m.winnerId !== null) {
    const found = next.matches.findIndex((n) => n.a?.id === m.winnerId || n.b?.id === m.winnerId);
    return found >= 0 ? found : null;
  }
  const box = Math.floor(at / 2);
  return next.roundNumbers.length === 0 && box < next.matches.length ? box : null;
}
