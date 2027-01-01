/**
 * Board numbers of individual rounds (docs/plans/knockout-live-tree.md):
 * one board per knockout match — all its games are played there — and the
 * fixed boards the director gave to players (`Player.boardNumberPair`).
 *
 * Pure. `seatPlannedRounds` runs on a finished generation plan
 * (round-generation/dispatch.ts), so who plays whom, the colours and the
 * order of the games stay what the generator decided; without a fixed board
 * and without a match of several games it changes nothing.
 */
import type { StageSeating } from "@/lib/follow-up/board-offsets";
import type { PlannedPairing, PlannedRound } from "@/lib/pairing/round-generation/plan";

export type FixedBoards = ReadonlyMap<string, number>;

/** The fixed boards among player rows (a withdrawn player keeps none). */
export function fixedBoardsOf(
  players: readonly { id: string; boardNumberPair?: number | null; active?: boolean }[],
): FixedBoards {
  const fixed = new Map<string, number>();
  for (const p of players) {
    if (typeof p.boardNumberPair === "number" && p.boardNumberPair > 0 && p.active !== false) fixed.set(p.id, p.boardNumberPair);
  }
  return fixed;
}

interface SeatRow {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
}

/**
 * The board of every table, in the order given. A table with a player on a
 * fixed board gets that board (two different fixed boards: the smaller one,
 * and `boardNotices` says so); every other table takes the next free one.
 * A bye needs no table, so it never takes a fixed board. `first`: where the
 * free ones begin (a stage's block, follow-up/board-offsets.ts).
 */
export function assignBoards(tables: readonly Omit<SeatRow, "boardNumber">[], fixed: FixedBoards, taken: Iterable<number> = [], first = 1): number[] {
  const used = new Set(taken);
  const boards = new Array<number>(tables.length).fill(0);
  tables.forEach((t, i) => {
    if (t.blackPlayerId === null) return;
    const wanted = [fixed.get(t.whitePlayerId), fixed.get(t.blackPlayerId)]
      .filter((b): b is number => b !== undefined)
      .sort((a, b) => a - b)
      .find((b) => !used.has(b));
    if (wanted === undefined) return;
    boards[i] = wanted;
    used.add(wanted);
  });
  let next = first;
  for (let i = 0; i < boards.length; i++) {
    if (boards[i] !== 0) continue;
    while (used.has(next)) next++;
    boards[i] = next;
    used.add(next);
  }
  return boards;
}

function samePair(a: PlannedPairing, b: PlannedPairing): boolean {
  return a.koBracketSlot !== undefined && a.koBracketSlot === b.koBracketSlot;
}

/** The rows of one round grouped into tables: a knockout match's games share one. */
function tablesOf(rows: readonly PlannedPairing[]): PlannedPairing[][] {
  const tables: PlannedPairing[][] = [];
  for (const row of [...rows].sort((a, b) => a.boardNumber - b.boardNumber)) {
    const table = tables.find((t) => samePair(t[0], row));
    if (table) table.push(row);
    else tables.push([row]);
  }
  return tables;
}

/**
 * The plan's rounds with their final boards. Tiebreak sub-rounds keep theirs.
 * Rounds of a plan that are played side by side (`parallel`: a bracket's
 * winner and loser round, the final and the third-place match) never share a
 * board: the match for third place takes the next one after the final, the
 * upper and the lower round of a double elimination count on through both
 * (`beside`: the boards of the other bracket's round, when only one of the two
 * is paired again).
 */
export function seatPlannedRounds(rounds: readonly PlannedRound[], fixed: FixedBoards, parallel: boolean, beside: readonly number[] = [], stage: StageSeating | null = null): PlannedRound[] {
  const first = (stage?.offset ?? 0) + 1;
  const own = stage && (stage.offset > 0 || stage.taken.length > 0);
  if (parallel && rounds.some((r) => r.fields.koBracketType === "LOSER") && rounds.every((r) => !r.fields.koTiebreakStage)) {
    return seatBothBrackets(rounds, fixed, [...beside, ...(stage?.taken ?? [])], first);
  }
  const taken = new Set<number>();
  const fixedBoards = new Set(fixed.values());
  let used: number[] = [];
  return rounds.map((round) => {
    const besideFinal = parallel && round.fields.koBracketType === "THIRD_PLACE" ? used : [];
    if (round.pairings.length === 0 || round.fields.koTiebreakStage) return round;
    const tables = tablesOf(round.pairings);
    used = round.pairings.map((p) => p.boardNumber);
    if (!own && fixed.size === 0 && besideFinal.length === 0 && tables.length === round.pairings.length) return round;
    const boards = assignBoards(tables.map((t) => t[0]), fixed, [...taken, ...besideFinal, ...(stage?.taken ?? [])], first);
    used = boards;
    if (parallel) for (const b of boards) if (fixedBoards.has(b)) taken.add(b);
    const boardOf = new Map<PlannedPairing, number>();
    tables.forEach((t, i) => {
      for (const row of t) boardOf.set(row, boards[i]);
    });
    return { ...round, pairings: round.pairings.map((p) => ({ ...p, boardNumber: boardOf.get(p)! })) };
  });
}

/** One set of boards for the upper and the lower round played side by side: the matches first, then the byes. */
function seatBothBrackets(rounds: readonly PlannedRound[], fixed: FixedBoards, beside: readonly number[], first: number): PlannedRound[] {
  const tables = rounds.flatMap((round, i) => tablesOf(round.pairings).map((rows) => ({ i, rows })));
  const isBye = (t: (typeof tables)[number]) => t.rows[0].blackPlayerId === null;
  const order = [...tables.filter((t) => !isBye(t)), ...tables.filter(isBye)];
  const boards = assignBoards(order.map((t) => t.rows[0]), fixed, beside, first);
  const boardOf = new Map(order.flatMap((t, i) => t.rows.map((row) => [row, boards[i]] as const)));
  return rounds.map((round) => ({ ...round, pairings: round.pairings.map((p) => ({ ...p, boardNumber: boardOf.get(p)! })) }));
}

/** What the director has to look at: a table whose board is not the fixed one of a player at it. */
export interface BoardNotice {
  /** One game of the table (a knockout match: its first one). */
  pairingId: string;
  board: number;
  /** The players at the table who have a fixed board, white first. */
  fixed: { playerId: string; name: string; board: number }[];
  /** `conflict`: two players with different fixed boards meet; `elsewhere`: the table is not on the fixed board. */
  kind: "conflict" | "elsewhere";
}

export function boardNotices(
  rows: readonly {
    id: string;
    boardNumber: number;
    koBracketSlot?: number | null;
    whitePlayer: { id: string; name: string } | null;
    blackPlayer: { id: string; name: string } | null;
  }[],
  fixed: FixedBoards,
): BoardNotice[] {
  const notices: BoardNotice[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    if (row.koBracketSlot != null) {
      if (seen.has(row.koBracketSlot)) continue;
      seen.add(row.koBracketSlot);
    }
    if (!row.whitePlayer || !row.blackPlayer) continue;
    const here = [row.whitePlayer, row.blackPlayer].flatMap((p) => {
      const board = fixed.get(p.id);
      return board === undefined ? [] : [{ playerId: p.id, name: p.name, board }];
    });
    const distinct = new Set(here.map((f) => f.board));
    if (distinct.size === 2) notices.push({ pairingId: row.id, board: row.boardNumber, fixed: here, kind: "conflict" });
    else if (distinct.size === 1 && !distinct.has(row.boardNumber)) {
      notices.push({ pairingId: row.id, board: row.boardNumber, fixed: here, kind: "elsewhere" });
    }
  }
  return notices;
}

/**
 * Put a table on another board: its games move there, and the table that was
 * there takes the board left free — so no board is ever given twice.
 * Null when the game is not in the round.
 */
export function moveToBoard(
  rows: readonly { id: string; boardNumber: number; koBracketSlot: number | null }[],
  pairingId: string,
  board: number,
): { changes: { id: string; boardNumber: number }[]; swapped: boolean } | null {
  const target = rows.find((r) => r.id === pairingId);
  if (!target) return null;
  const isMine = (r: (typeof rows)[number]) =>
    r.id === target.id || (target.koBracketSlot !== null && r.koBracketSlot === target.koBracketSlot);
  if (target.boardNumber === board) return { changes: [], swapped: false };
  const mine = rows.filter(isMine);
  const there = rows.filter((r) => !isMine(r) && r.boardNumber === board);
  return {
    changes: [
      ...mine.map((r) => ({ id: r.id, boardNumber: board })),
      ...there.map((r) => ({ id: r.id, boardNumber: target.boardNumber })),
    ],
    swapped: there.length > 0,
  };
}

/** The first board given to two tables, or null (a knockout match's games share theirs). */
export function duplicateBoard(
  rows: readonly { boardNumber: number; koBracketSlot?: number | null; whitePlayerId: string; blackPlayerId: string | null }[],
): number | null {
  const owner = new Map<number, string>();
  for (const r of rows) {
    const table = r.blackPlayerId === null ? r.whitePlayerId : [r.whitePlayerId, r.blackPlayerId].sort().join("|");
    const seen = owner.get(r.boardNumber);
    if (seen !== undefined && seen !== table) return r.boardNumber;
    owner.set(r.boardNumber, table);
  }
  return null;
}
