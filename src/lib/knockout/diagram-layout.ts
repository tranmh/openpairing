/**
 * Where the boxes of a bracket section stand (docs/plans/knockout-live-tree.md).
 * Pure: columns in, coordinates out. A box stands level with the middle of the
 * boxes that lead to it, never closer than `gap` to the one above.
 *
 * A big winner bracket runs from both sides to the final in the middle: the
 * half of the first semi-final left, the other one right, or the other way
 * round (`swap`). Hidden rounds are left out and the lines go on to the next
 * round on show. The match for third place stands under the final, in its
 * column, with red lines from the semi-finals. All of it is only a way to
 * look at the bracket: matches, boards and results are read, never changed.
 */
import type { BracketColumn, BracketSection, BracketView, MatchCell, MatchView } from "./match-view";

export const DIAGRAM = { boxWidth: 196, boxHeight: 58, boardWidth: 30, columnGap: 36, gap: 14, header: 30, caption: 22 } as const;

/** Widths inside a box that shows its games as a table. */
export const BOX_TABLE = { name: 150, game: 28, tiebreak: 58, armageddon: 72, total: 54, head: 18 } as const;

/** From this many rounds on (more than 32 in the field) the bracket is drawn from both sides. */
export const TWO_SIDED_ROUNDS = 6;

/** The width of one game's field in a box. */
export function gameWidth(stage: MatchCell["stage"]): number {
  return stage === null ? BOX_TABLE.game : stage === "ARMAGEDDON" ? BOX_TABLE.armageddon : BOX_TABLE.tiebreak;
}

/**
 * The size of a section's boxes: once a match has several games every box has
 * room for the widest match table (names, a field per game, the total).
 */
export function boxSize(columns: readonly { matches: readonly { cells: readonly Pick<MatchCell, "stage">[] }[] }[]): { width: number; height: number } {
  const matches = columns.flatMap((c) => c.matches).filter((m) => m.cells.length > 1);
  if (matches.length === 0) return { width: DIAGRAM.boxWidth, height: DIAGRAM.boxHeight };
  const games = Math.max(...matches.map((m) => m.cells.reduce((sum, c) => sum + gameWidth(c.stage), 0)));
  return { width: BOX_TABLE.name + games + BOX_TABLE.total, height: DIAGRAM.boxHeight + BOX_TABLE.head };
}

type Side = "left" | "right" | "centre";
type LayoutColumn = Pick<BracketColumn, "koBracketType" | "koRoundIndex" | "matches" | "next">;

export interface PlacedMatch {
  match: MatchView;
  /** The left edge of the box with its board number, and its top. */
  x: number;
  y: number;
  /** The board number stands on the outer side. */
  boardRight: boolean;
}

/** A round as drawn; a round of a two-sided bracket is drawn twice. */
export interface PlacedColumn {
  key: string;
  koBracketType: string;
  koRoundIndex: number;
  /** The left edge of the round, board numbers included, and its heading's top. */
  x: number;
  captionY: number;
  side: Side;
  matches: PlacedMatch[];
}

export interface TreeLayout {
  width: number;
  height: number;
  columns: PlacedColumn[];
  /** The winners' ways and (to the match for third place) the losers', as SVG paths. */
  lines: string[];
  loserLines: string[];
}

export interface TreeOptions {
  /** Keys (`roundKeyOf`) of the rounds left out. */
  hidden?: ReadonlySet<string>;
  twoSided?: boolean;
  /** Two-sided: the halves change places. */
  swap?: boolean;
  /** The match for third place, under the last column. */
  third?: LayoutColumn | null;
  box?: { width: number; height: number };
  /** The room between two rounds. */
  columnGap?: number;
}

/** The widest a box and the room between two rounds grow on a wide screen. */
const WIDEST = { box: 130, gap: 110 } as const;

/**
 * Boxes and gaps for a screen of `available` pixels: where the rounds leave
 * room, the boxes (the names) grow first, then the gaps. A bracket wider than
 * the screen keeps its size and scrolls sideways.
 */
export function fitTree(strips: number, box: { width: number; height: number }, available: number | null): { box: { width: number; height: number }; columnGap: number } {
  const { boardWidth, columnGap } = DIAGRAM;
  const free = (available ?? 0) - (strips * (boardWidth + box.width + columnGap) - columnGap);
  if (strips === 0 || free <= 0) return { box, columnGap };
  const wider = Math.min(WIDEST.box, Math.floor(free / strips));
  const rest = free - wider * strips;
  return {
    box: { ...box, width: box.width + wider },
    columnGap: columnGap + (strips > 1 ? Math.min(WIDEST.gap, Math.floor(rest / (strips - 1))) : 0),
  };
}

/** The name of a round in the choice of rounds on show. The match for third place goes with the final. */
export function roundKeyOf(column: Pick<BracketColumn, "koBracketType" | "koRoundIndex">): string {
  return `${column.koBracketType}-${column.koRoundIndex}`;
}

/** The sections as trees: the match for third place is drawn in the winner bracket. */
export function treeSections(bracket: BracketView): { section: BracketSection; third: BracketColumn | null; twoSided: boolean }[] {
  const third = bracket.sections.find((s) => s.kind === "THIRD_PLACE")?.columns[0] ?? null;
  const winner = bracket.sections.find((s) => s.kind === "WINNER");
  const joined = third !== null && winner !== undefined && winner.columns.at(-1)?.matches.length === 1;
  return bracket.sections
    .filter((s) => !(joined && s.kind === "THIRD_PLACE"))
    .map((section) => ({
      section,
      third: joined && section.kind === "WINNER" ? third : null,
      twoSided: !bracket.double && section.kind === "WINNER" && bracket.winnerRounds >= TWO_SIDED_ROUNDS && section.columns.length > 1,
    }));
}

/** How many rounds stand side by side; a two-sided bracket draws all but the final twice. */
export function stripCount(columns: readonly LayoutColumn[], { hidden, twoSided }: TreeOptions): number {
  const shown = columns.filter((c) => !hidden?.has(roundKeyOf(c)));
  const centred = shown.includes(columns[columns.length - 1]);
  return twoSided ? 2 * shown.length - (centred ? 1 : 0) : shown.length;
}

export function treeLayout(columns: readonly LayoutColumn[], options: TreeOptions = {}): TreeLayout {
  const { hidden, twoSided = false, swap = false, third = null, box = { width: DIAGRAM.boxWidth, height: DIAGRAM.boxHeight } } = options;
  const { boardWidth, gap, header, caption } = DIAGRAM;
  const columnGap = options.columnGap ?? DIAGRAM.columnGap;
  const step = box.height + gap;
  const block = boardWidth + box.width;

  const sides = twoSided ? sidesOf(columns, swap) : columns.map((c) => c.matches.map((): Side => "left"));
  const shown = columns.flatMap((_, c) => (hidden?.has(roundKeyOf(columns[c])) ? [] : [c]));
  const last = columns.length - 1;
  const centred = twoSided && shown.includes(last);
  const wings = centred ? shown.slice(0, -1) : shown;
  // From left to right: the left half, the final, the right half mirrored.
  const strips: { c: number; side: Side }[] = twoSided
    ? [
        ...wings.map((c) => ({ c, side: "left" as const })),
        ...(centred ? [{ c: last, side: "centre" as const }] : []),
        ...[...wings].reverse().map((c) => ({ c, side: "right" as const })),
      ]
    : shown.map((c) => ({ c, side: "left" as const }));

  /** The next match on show a match leads to. */
  const target = (c: number, at: number): { c: number; at: number } | null => {
    const to = columns[c].next[at];
    if (to === null || to === undefined || columns[c + 1]?.matches[to] === undefined) return null;
    return shown.includes(c + 1) ? { c: c + 1, at: to } : target(c + 1, to);
  };

  const placed = new Map<string, PlacedMatch & { side: Side }>();
  const id = (c: number, at: number) => `${c}:${at}`;
  for (const [n, c] of shown.entries()) {
    const before = shown[n - 1];
    const free: Record<Side, number> = { left: header, right: header, centre: header };
    columns[c].matches.forEach((match, at) => {
      const side = centred && c === last ? "centre" : sides[c][at];
      const strip = strips.findIndex((s) => s.c === c && s.side === side);
      const sources =
        before === undefined
          ? []
          : columns[before].matches.flatMap((_, from) => {
              const to = target(before, from);
              return to?.c === c && to.at === at ? [placed.get(id(before, from))!.y] : [];
            });
      const wanted = sources.length > 0 ? sources.reduce((a, b) => a + b, 0) / sources.length : free[side];
      const y = Math.max(free[side], wanted);
      free[side] = y + step;
      placed.set(id(c, at), { match, x: strip * (block + columnGap), y, boardRight: side === "right", side });
    });
  }

  const drawn: PlacedColumn[] = strips.map(({ c, side }, strip) => {
    const matches = columns[c].matches.flatMap((_, at) => {
      const p = placed.get(id(c, at))!;
      return p.side === side ? [{ match: p.match, x: p.x, y: p.y, boardRight: p.boardRight }] : [];
    });
    return {
      key: `${roundKeyOf(columns[c])}-${side}`,
      koBracketType: columns[c].koBracketType,
      koRoundIndex: columns[c].koRoundIndex,
      x: strip * (block + columnGap),
      // The final in the middle has its heading right above it.
      captionY: side === "centre" ? Math.max(0, (matches[0]?.y ?? header) - caption) : 0,
      side,
      matches,
    };
  });

  // The way out of a box and into the next one, towards the middle.
  const boxLeft = (p: PlacedMatch) => p.x + (p.boardRight ? 0 : boardWidth);
  const path = (from: PlacedMatch, to: PlacedMatch, bend: number, drop: number) => {
    const right = to.x < from.x;
    const fromX = right ? boxLeft(from) : boxLeft(from) + box.width;
    // Up to the box, or up to its board number once that is in the way.
    const boardInTheWay = to.match.board !== null && to.boardRight === right;
    const toX = right ? boxLeft(to) + box.width + (boardInTheWay ? boardWidth - 6 : 0) : boxLeft(to) - (boardInTheWay ? boardWidth - 6 : 0);
    const midX = fromX + (right ? -1 : 1) * (columnGap / 2 + bend);
    return `M${fromX} ${from.y + box.height / 2 + drop}H${midX}V${to.y + box.height / 2}H${toX}`;
  };
  const lines = shown.flatMap((c) =>
    columns[c].matches.flatMap((_, at) => {
      const to = target(c, at);
      return to ? [path(placed.get(id(c, at))!, placed.get(id(to.c, to.at))!, 0, 0)] : [];
    }),
  );

  const loserLines: string[] = [];
  const final = placed.get(id(last, 0));
  if (third && final && third.matches.length > 0) {
    const under: PlacedMatch = { match: third.matches[0], x: final.x, y: final.y + step + caption, boardRight: final.boardRight };
    drawn.push({
      key: roundKeyOf(third),
      koBracketType: third.koBracketType,
      koRoundIndex: third.koRoundIndex,
      x: final.x,
      captionY: under.y - caption,
      side: final.side,
      matches: [under],
    });
    if (shown.includes(last - 1)) {
      loserLines.push(...columns[last - 1].matches.map((_, at) => path(placed.get(id(last - 1, at))!, under, 7, box.height / 4)));
    }
  }

  const bottom = Math.max(header, ...drawn.flatMap((c) => c.matches.map((m) => m.y + box.height)));
  return { width: Math.max(0, strips.length * (block + columnGap) - columnGap), height: bottom + 2, columns: drawn, lines, loserLines };
}

/** Which half of the bracket a match belongs to: that of the semi-final it leads to. */
function sidesOf(columns: readonly LayoutColumn[], swap: boolean): Side[][] {
  const halves: Side[] = swap ? ["right", "left"] : ["left", "right"];
  const sides: Side[][] = columns.map((c) => c.matches.map(() => "centre"));
  for (let c = columns.length - 2; c >= 0; c--) {
    const count = columns[c].matches.length;
    sides[c] = columns[c].matches.map((_, at) => {
      const half = halves[at * 2 < count ? 0 : 1];
      if (c === columns.length - 2) return half;
      const to = columns[c].next[at];
      // A match that leads nowhere (made by hand) stands where the seeding had it.
      return (to === null || to === undefined ? undefined : sides[c + 1][to]) ?? half;
    });
  }
  return sides;
}
