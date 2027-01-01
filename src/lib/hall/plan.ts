/**
 * The hall plan (docs/plans/tournament-day.md): rooms with tables and what
 * else stands there. Pure. A unit is ten centimetres; x and y are the middle
 * of a piece, measured from the room's upper left corner.
 */
import { z } from "zod";

export const ITEM_KINDS = ["table", "entrance", "stage", "label"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

const id = z.string().min(1).max(40);
export const hallItemSchema = z.object({
  id,
  kind: z.enum(ITEM_KINDS),
  x: z.number().min(0).max(2000),
  y: z.number().min(0).max(2000),
  width: z.number().min(2).max(2000),
  height: z.number().min(2).max(2000),
  /** Degrees, clockwise. */
  rotation: z.number().int().min(0).max(359),
  /** Tables: the number on it. */
  board: z.number().int().min(1).max(9999).nullish(),
  /** Labels, and another name for the entrance or the stage. */
  text: z.string().trim().max(60).nullish(),
});
export const hallRoomSchema = z.object({ id, name: z.string().trim().min(1).max(60), width: z.number().min(20).max(2000), height: z.number().min(20).max(2000), items: z.array(hallItemSchema).max(1000) });
export const hallLayoutSchema = z.object({ rooms: z.array(hallRoomSchema).max(30) });
export type HallItem = z.infer<typeof hallItemSchema>;
export type HallRoom = z.infer<typeof hallRoomSchema>;
export type HallLayout = z.infer<typeof hallLayoutSchema>;

export const hallTemplateSchema = z.object({ name: z.string().trim().min(1).max(80), layout: hallLayoutSchema });

export const readLayout = (value: unknown): HallLayout => {
  const layout = hallLayoutSchema.safeParse(value);
  return layout.success ? layout.data : { rooms: [] };
};

export const SIZE: Record<ItemKind, { width: number; height: number }> = {
  table: { width: 12, height: 8 },
  entrance: { width: 14, height: 5 },
  stage: { width: 50, height: 15 },
  label: { width: 30, height: 6 },
};

const boardsOf = (layout: HallLayout) => layout.rooms.flatMap((r) => r.items.flatMap((i) => (i.kind === "table" && i.board ? [i.board] : [])));

/** Numbers standing on more than one table. */
export function doubleBoards(layout: HallLayout): number[] {
  const seen = new Set<number>();
  return [...new Set(boardsOf(layout).filter((b) => seen.has(b) || !seen.add(b)))].sort((a, b) => a - b);
}

/** The needed boards no table carries. */
export function boardsWithoutTable(layout: HallLayout, needed: readonly number[]): number[] {
  const there = new Set(boardsOf(layout));
  return [...new Set(needed)].filter((b) => !there.has(b)).sort((a, b) => a - b);
}

/** The first free spot for a new piece, row by row; a full room: its middle. */
export function freeSpot(room: HallRoom, { width, height }: { width: number; height: number }): { x: number; y: number } {
  const free = (x: number, y: number) => room.items.every((i) => {
    const reach = i.rotation % 180 === 0 ? [i.width / 2, i.height / 2] : Array(2).fill(Math.hypot(i.width, i.height) / 2);
    return Math.abs(i.x - x) >= reach[0] + width / 2 + 2 || Math.abs(i.y - y) >= reach[1] + height / 2 + 2;
  });
  for (let y = height / 2 + 2; y + height / 2 <= room.height; y += 4) for (let x = width / 2 + 2; x + width / 2 <= room.width; x += 4) if (free(x, y)) return { x, y };
  return { x: room.width / 2, y: room.height / 2 };
}

/** Rows of tables with numbers counted on from left to right; what does not fit makes the room larger. */
export function addRows(room: HallRoom, rows: number, perRow: number, firstBoard: number, newId: () => string): HallRoom {
  const { width, height } = SIZE.table;
  const [stepX, stepY] = [width + 6, height + 12];
  const top = room.items.length === 0 ? 10 : Math.max(...room.items.map((i) => i.y + i.height / 2)) + 10;
  const tables = Array.from({ length: rows * perRow }, (_, n): HallItem => ({
    id: newId(), kind: "table", x: 6 + width / 2 + (n % perRow) * stepX, y: top + height / 2 + Math.floor(n / perRow) * stepY, width, height, rotation: 0, board: firstBoard + n, text: null,
  }));
  return { ...room, width: Math.max(room.width, 6 + perRow * stepX), height: Math.max(room.height, top + rows * stepY), items: [...room.items, ...tables] };
}

export interface TablePlace {
  roomId: string;
  room: string;
  /** Left, middle or right third of the drawn room; top, middle or bottom. */
  across: "left" | "middle" | "right";
  down: "top" | "middle" | "bottom";
}

export function placeOf(layout: HallLayout, board: number): TablePlace | null {
  for (const room of layout.rooms) {
    const table = room.items.find((i) => i.kind === "table" && i.board === board);
    if (!table) continue;
    const third = (value: number, whole: number) => Math.min(2, Math.max(0, Math.floor((value / whole) * 3)));
    return { roomId: room.id, room: room.name, across: (["left", "middle", "right"] as const)[third(table.x, room.width)], down: (["top", "middle", "bottom"] as const)[third(table.y, room.height)] };
  }
  return null;
}
