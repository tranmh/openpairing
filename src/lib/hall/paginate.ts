/**
 * Splits printed tables into sheets by the measured heights of their rows
 * (docs/plans/hall-print-and-projector.md). Pure: no row is cut, every part
 * of a table starts with its head again.
 */
export interface MeasuredTable {
  /** The table's title (a group's name), printed above every part; 0 = none. */
  titleHeight: number;
  headHeight: number;
  rowHeights: readonly number[];
}

/** Rows `from` (included) to `to` (excluded) of one table. */
export interface SheetPart {
  table: number;
  from: number;
  to: number;
}

export function paginate(tables: readonly MeasuredTable[], sheetHeight: number, gap: number): SheetPart[][] {
  const sheets: SheetPart[][] = [[]];
  let used = 0;
  tables.forEach((t, table) => {
    let from = 0;
    while (from < t.rowHeights.length) {
      const sheet = sheets[sheets.length - 1];
      let height = used + (sheet.length > 0 ? gap : 0) + t.titleHeight + t.headHeight;
      let to = from;
      while (to < t.rowHeights.length && height + t.rowHeights[to] <= sheetHeight) height += t.rowHeights[to++];
      if (to === from) {
        if (sheet.length > 0) {
          sheets.push([]);
          used = 0;
          continue;
        }
        // A row higher than a sheet: alone on its own, never an endless loop.
        height += t.rowHeights[to++];
      }
      sheet.push({ table, from, to });
      used = height;
      from = to;
      if (from < t.rowHeights.length) {
        sheets.push([]);
        used = 0;
      }
    }
  });
  return sheets;
}
