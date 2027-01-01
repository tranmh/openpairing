/** Name badges and table cards on A4 sheets (docs/plans/tournament-day.md). Pure, in millimetres. */
import { z } from "zod";

export const CARD_KINDS = ["badges", "tables", "numbers"] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/** Common sizes; any other from 40 × 25 up to the sheet is possible. */
export const CARD_SIZES = [
  { width: 90, height: 55 },
  { width: 85, height: 54 },
  { width: 105, height: 74 },
  { width: 148, height: 105 },
  { width: 210, height: 99 },
] as const;

export interface CardSheet {
  /** The sheet lies on its side. */
  landscape: boolean;
  /** The most cards one sheet takes. */
  max: number;
  /** The upper left corner of every card, in reading order. */
  places: { x: number; y: number }[];
}

/** Cards edge to edge in the middle of the sheet, so one cut serves two; the way round that takes more. */
export function cardSheet(width: number, height: number, perPage?: number): CardSheet {
  const grid = (landscape: boolean) => {
    const [w, h] = landscape ? [297, 210] : [210, 297];
    return { landscape, w, h, columns: Math.floor(w / width), rows: Math.floor(h / height) };
  };
  const [portrait, side] = [grid(false), grid(true)];
  const g = side.columns * side.rows > portrait.columns * portrait.rows ? side : portrait;
  const max = g.columns * g.rows;
  const count = Math.min(max, Math.max(1, perPage ?? max));
  const columns = Math.min(g.columns, count);
  const rows = Math.ceil(count / g.columns);
  const x0 = (g.w - columns * width) / 2;
  const y0 = (g.h - rows * height) / 2;
  return { landscape: g.landscape, max, places: Array.from({ length: count }, (_, i) => ({ x: x0 + (i % g.columns) * width, y: y0 + Math.floor(i / g.columns) * height })) };
}

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

/** The query of the card route. `players`: starting ranks, for single reprints. */
export const cardQuerySchema = z.object({
  kind: z.enum(CARD_KINDS),
  width: int(40, 210),
  height: int(25, 297),
  perPage: int(1, 100).optional(),
  round: int(1, 1000).optional(),
  from: int(1, 9999).optional(),
  to: int(1, 9999).optional(),
  players: z
    .string()
    .regex(/^\d{1,5}(,\d{1,5})*$/)
    .max(6000)
    .transform((s) => s.split(",").map(Number))
    .optional(),
});
export type CardQuery = z.infer<typeof cardQuerySchema>;
