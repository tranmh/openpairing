/**
 * The projector view's grid (docs/plans/hall-print-and-projector.md): the
 * number of columns that allows the largest font with every row on one
 * screen. Pure; lengths in px, widths of a row's parts in em.
 */
export interface ProjectorLayout {
  columns: number;
  rows: number;
  fontSize: number;
}

export const ROW_EM = 1.45;
export const COLUMN_GAP_EM = 1.4;
/** The bounds a name's share stays in, and the air behind a name. */
const NAME_MIN_EM = 4;
const NAME_MAX_EM = 11;
const NAME_GAP_EM = 0.4;

/** The widths of a row's board number and result: "1:0", or a score such as "1,5:0,5". */
export function fixedEm(maxBoard: number, scores: boolean): { board: number; result: number } {
  return { board: maxBoard > 99 ? 2.3 : 1.7, result: scores ? 3.9 : 2.7 };
}

/** The room per name from the names' own widths: most in full, a few much longer ones cut. */
export function nameEm(widths: readonly number[]): number {
  if (widths.length === 0) return NAME_MIN_EM;
  const sorted = [...widths].sort((a, b) => a - b);
  const typical = sorted[Math.floor((sorted.length - 1) * 0.9)];
  const room = Math.max(...sorted.filter((w) => w <= typical * 1.15));
  return Math.min(NAME_MAX_EM, Math.max(NAME_MIN_EM, room + NAME_GAP_EM));
}

export function projectorLayout(count: number, nameWidths: readonly number[], fixed: { board: number; result: number }, width: number, height: number): ProjectorLayout {
  const row = fixed.board + fixed.result + 2 * nameEm(nameWidths);
  let best: ProjectorLayout = { columns: 1, rows: Math.max(1, count), fontSize: 0 };
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.max(1, Math.ceil(count / columns));
    const byHeight = height / rows / ROW_EM;
    const byWidth = width / (columns * row + (columns - 1) * COLUMN_GAP_EM);
    const fontSize = Math.floor(Math.min(byHeight, byWidth) * 10) / 10;
    if (fontSize > best.fontSize) best = { columns, rows, fontSize };
    if (byWidth < best.fontSize) break;
  }
  return best;
}
