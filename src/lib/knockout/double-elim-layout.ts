/**
 * Where the boxes of a double elimination stand (docs/plans/double-elimination.md):
 * the upper bracket on top, a dotted line, the lower bracket below, the grand
 * final to the right of both, level with the middle of the two finals and
 * joined to them. Each bracket is laid out on its own (`treeLayout`), its
 * hidden rounds left out. Pure: columns in, coordinates out.
 */
import { DIAGRAM, roundKeyOf, treeLayout, type PlacedColumn, type PlacedMatch, type TreeLayout, type TreeOptions } from "./diagram-layout";
import type { BracketView } from "./match-view";

/** Room for a bracket's heading above its rounds, and around the dotted line. */
const HEADING = 26;
const DIVIDE = 34;

export interface DoubleTreeLayout extends TreeLayout {
  headings: { kind: "WINNER" | "LOSER"; y: number }[];
  /** The dotted line between the brackets; null when only one is on show. */
  dividerY: number | null;
}

export function doubleTreeLayout(bracket: BracketView, { hidden, box, columnGap = DIAGRAM.columnGap }: { hidden?: ReadonlySet<string>; box: NonNullable<TreeOptions["box"]>; columnGap?: number }): DoubleTreeLayout {
  const { boardWidth, header, caption } = DIAGRAM;
  const out: DoubleTreeLayout = { width: 0, height: 0, columns: [], lines: [], loserLines: [], headings: [], dividerY: null };
  // The boxes the grand final's lines start from: the last round on show of each bracket.
  const ends: PlacedMatch[] = [];

  for (const kind of ["WINNER", "LOSER"] as const) {
    const columns = bracket.sections.find((s) => s.kind === kind)?.columns ?? [];
    const own = treeLayout(columns, { hidden, box, columnGap });
    if (own.columns.length === 0) continue;
    if (out.headings.length > 0) {
      out.dividerY = out.height + DIVIDE / 2;
      out.height += DIVIDE;
    }
    const top = out.height + HEADING;
    out.headings.push({ kind, y: out.height });
    const placed = own.columns.map((c) => ({ ...c, captionY: c.captionY + top, matches: c.matches.map((m) => ({ ...m, y: m.y + top })) }));
    out.columns.push(...placed);
    out.lines.push(...own.lines.map((d) => moveDown(d, top)));
    out.width = Math.max(out.width, own.width);
    out.height = top + own.height;
    ends.push(...(placed.at(-1)?.matches ?? []));
  }

  const finals = (bracket.sections.find((s) => s.kind === "GRAND_FINAL")?.columns ?? []).filter((c) => !hidden?.has(roundKeyOf(c)));
  const middle = ends.length > 0 ? (ends[0].y + ends[ends.length - 1].y) / 2 : header;
  let before = ends;
  for (const column of finals) {
    const x = out.width > 0 ? out.width + columnGap : 0;
    const placed: PlacedColumn = {
      key: roundKeyOf(column),
      koBracketType: column.koBracketType,
      koRoundIndex: column.koRoundIndex,
      x,
      captionY: middle - caption,
      side: "left",
      matches: column.matches.map((match, i) => ({ match, x, y: middle + i * (box.height + DIAGRAM.gap), boardRight: false })),
    };
    const to = placed.matches[0];
    if (to) out.lines.push(...before.map((from) => joined(from, to, box, columnGap)));
    before = placed.matches;
    out.columns.push(placed);
    out.width = x + boardWidth + box.width;
    out.height = Math.max(out.height, middle + box.height + 2);
  }
  return out;
}

/** From a box to the right, up or down right before the target, into its middle. */
function joined(from: PlacedMatch, to: PlacedMatch, box: { width: number; height: number }, columnGap: number): string {
  const { boardWidth } = DIAGRAM;
  const toX = to.x + boardWidth - (to.match.board !== null ? boardWidth - 6 : 0);
  return `M${from.x + boardWidth + box.width} ${from.y + box.height / 2}H${to.x - columnGap / 2}V${to.y + box.height / 2}H${toX}`;
}

/** A path of `treeLayout` (`Mx yHxVyHx`), `by` further down. */
function moveDown(path: string, by: number): string {
  return path.replace(/^M(\S+) ([\d.]+)H/, (_, x, y) => `M${x} ${Number(y) + by}H`).replace(/V([\d.]+)/, (_, y) => `V${Number(y) + by}`);
}
