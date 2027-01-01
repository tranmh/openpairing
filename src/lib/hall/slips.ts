/**
 * The slips laid out at the boards: one section per pairing with a line for
 * the result of each game (docs/plans/live-preview-group-knockout-slips-stats.md, 4).
 * Pure.
 */

export interface SlipSide {
  id: string;
  name: string;
}
/** A row of the round: one game, or an encounter of several (`games`). */
export interface SlipRow {
  board: number;
  white: SlipSide;
  black: SlipSide | null;
  games: number;
  /** The player of the black pieces stands on the left (the home team of a match). */
  blackLeft?: boolean;
  /** A group's name; null = the round has none. */
  group: string | null;
}
export interface Slip {
  board: number;
  group: string | null;
  left: SlipSide;
  right: SlipSide;
  /** The colour of `left` in each game. */
  colours: ("WHITE" | "BLACK")[];
}

/** One slip per pairing in the order of the rows; the games of one knockout match share a slip, a bye has none. */
export function slipsOf(rows: readonly SlipRow[]): Slip[] {
  const slips = new Map<string, Slip>();
  for (const row of rows) {
    if (!row.black) continue;
    const key = [row.white.id, row.black.id].sort().join(" ");
    let slip = slips.get(key);
    if (!slip) slips.set(key, (slip = { board: row.board, group: row.group, left: row.blackLeft ? row.black : row.white, right: row.blackLeft ? row.white : row.black, colours: [] }));
    for (let game = 0; game < row.games; game++) {
      const white = (slip.left.id === row.white.id) === (game % 2 === 0);
      slip.colours.push(white ? "WHITE" : "BLACK");
    }
  }
  return [...slips.values()];
}

/** Millimetres. */
export const SLIP_LINE = 9;
export const SLIP_PADDING = 6;
const SLIP_MIN = 24;

export function slipHeight(slip: Pick<Slip, "colours">): number {
  return Math.max(SLIP_MIN, slip.colours.length * SLIP_LINE) + 2 * SLIP_PADDING;
}

/** The slips dealt out to sheets of `height` mm, none cut. */
export function slipSheets(slips: readonly Slip[], height: number): Slip[][] {
  const sheets: Slip[][] = [];
  let used = Infinity;
  for (const slip of slips) {
    const h = slipHeight(slip);
    if (used + h > height) {
      sheets.push([]);
      used = 0;
    }
    sheets[sheets.length - 1].push(slip);
    used += h;
  }
  return sheets;
}
