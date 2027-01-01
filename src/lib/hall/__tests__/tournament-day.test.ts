/** The pure rules of the tournament day (docs/plans/tournament-day.md). */
import { PDFDocument } from "pdf-lib";
import { cardQuerySchema, cardSheet } from "../cards";
import { cardsPdf, fitLines, type Card } from "../cards-pdf";
import { applyClockAction, clockAt, clockText, graceOf, type RoundClock } from "../clock";
import { addRows, boardsWithoutTable, doubleBoards, freeSpot, placeOf, type HallRoom } from "../plan";
import { numberTables } from "../tables";
import { exceedsGrace, playerReportSchema } from "@/lib/player-reports/rules";

const start = Date.parse("2027-01-10T10:00:00Z");
const clock = (more: Partial<RoundClock> = {}): RoundClock => ({ round: 1, startsAt: new Date(start).toISOString(), graceMinutes: 30, pausedAt: null, ...more });
const sec = 1000;

describe("round clock", () => {
  it.each([
    ["before the start", -90 * sec, "before", 90],
    ["part of a second counts as a whole one", -89.4 * sec, "before", 90],
    ["at the start the grace period begins", 0, "grace", 1800],
    ["last second", 1799.5 * sec, "grace", 1],
    ["over", 1800 * sec, "expired", 0],
  ])("%s", (_n, at, phase, seconds) => expect(clockAt(clock(), start + at)).toEqual({ phase, seconds, paused: false }));

  it("without a grace period it is over at the start", () => expect(clockAt(clock({ graceMinutes: 0 }), start).phase).toBe("expired"));

  it("stands still while paused and goes on where it stopped", () => {
    const pausedAt = new Date(start - 60 * sec);
    expect(clockAt(clock({ pausedAt: pausedAt.toISOString() }), start + 600 * sec)).toEqual({ phase: "before", seconds: 60, paused: true });
    const row = applyClockAction({ dateTime: new Date(start), pausedAt }, { action: "resume", round: 1 }, new Date(start + 240 * sec))!;
    expect(row).toEqual({ dateTime: new Date(start + 300 * sec), pausedAt: null });
  });

  it("start, shift, and a second pause", () => {
    const now = new Date(start - 5 * sec);
    expect(applyClockAction(null, { action: "start", round: 1 }, now)?.dateTime).toEqual(now);
    expect(applyClockAction(null, { action: "shift", round: 1, minutes: 5 }, now)).toBeNull();
    expect(applyClockAction({ dateTime: new Date(start), pausedAt: null }, { action: "shift", round: 1, minutes: -5 }, now)?.dateTime).toEqual(new Date(start - 300 * sec));
    const paused = new Date(start - 100 * sec);
    expect(applyClockAction({ dateTime: new Date(start), pausedAt: paused }, { action: "pause", round: 1 }, now)?.pausedAt).toEqual(paused);
  });

  it("a round without a grace period takes the one before", () => {
    const rows = [{ roundNumber: 1, graceMinutes: 15 }, { roundNumber: 2, graceMinutes: null }, { roundNumber: 3, graceMinutes: 60 }];
    expect([1, 2, 3, 4].map((r) => graceOf(rows, r))).toEqual([15, 15, 60, 60]);
    expect(graceOf([], 1)).toBe(30);
  });

  it("text", () => expect([0, 61, 3600, 90061].map(clockText)).toEqual(["0:00", "1:01", "1:00:00", "25:01:01"]));
});

describe("tables", () => {
  const at = (section: string | null, board: number) => ({ section, board });
  it("keeps the board numbers of a list without repeats, gaps too", () => expect(numberTables([at(null, 1), at(null, 4)], false).map((t) => t.number)).toEqual([1, 4]));
  it("counts on where boards start again", () => {
    const boards = [at("A", 1), at("A", 2), at("A", 4), at("B", 1), at("B", 2)];
    expect(numberTables(boards, false).map((t) => t.number)).toEqual([1, 2, 4, 5, 6]);
    expect(numberTables([at("B", 2)], true).map((t) => t.number)).toEqual([2]);
  });
});

describe("cards", () => {
  it("fills the sheet the way round that takes more, and never beyond its edge", () => {
    for (const [w, h] of [[90, 55], [85, 54], [105, 74], [148, 105], [210, 99], [210, 297], [297, 210].reverse(), [40, 25]]) {
      const s = cardSheet(w, h);
      const [W, H] = s.landscape ? [297, 210] : [210, 297];
      expect(s.places).toHaveLength(s.max);
      expect(s.max).toBeGreaterThan(0);
      for (const p of s.places) expect(p.x >= 0 && p.y >= 0 && p.x + w <= W + 1e-9 && p.y + h <= H + 1e-9).toBe(true);
    }
    expect(cardSheet(90, 55).max).toBe(10);
  });
  it("fewer per page on request, not more than fit", () => {
    expect(cardSheet(90, 55, 4).places).toHaveLength(4);
    expect(cardSheet(90, 55, 99).places).toHaveLength(10);
  });
  it("makes a long name smaller and keeps all of it", () => {
    const font = { width: (s: string, size: number) => s.length * size * 0.5 };
    const name = "Freiherr von Hohenzollern-Sigmaringen zu Wittgenstein, Maximilian-Alexander";
    const { size, lines } = fitLines(font, name, 200, 60, 40);
    expect(lines.join(" ")).toBe(name);
    for (const l of lines) expect(font.width(l, size)).toBeLessThanOrEqual(200 + 1e-6);
    expect(fitLines(font, "Li", 200, 60, 40)).toEqual({ size: 40, lines: ["Li"] });
  });
  it("one PDF page per full sheet", async () => {
    const cards: Card[] = Array.from({ length: 11 }, (_, i) => ({ kind: "number", number: i + 1 }));
    const pdf = await PDFDocument.load(await cardsPdf("x", cards, { width: 90, height: 55 }));
    expect(pdf.getPageCount()).toBe(2);
    expect(Math.round(pdf.getPage(0).getWidth())).toBe(595);
  });
  it("the query names single players by starting rank", () => {
    expect(cardQuerySchema.parse({ kind: "badges", width: "90", height: "55", players: "3,12" })).toMatchObject({ players: [3, 12] });
    expect(cardQuerySchema.safeParse({ kind: "badges", width: "90", height: "55", players: "3;DROP" }).success).toBe(false);
    expect(cardQuerySchema.safeParse({ kind: "badges", width: "211", height: "55" }).success).toBe(false);
  });
});

describe("hall plan", () => {
  let n = 0;
  const room = (): HallRoom => ({ id: "r", name: "Saal", width: 100, height: 100, items: [] });
  it("rows at once, all inside the room", () => {
    const r = addRows(room(), 3, 8, 11, () => `i${n++}`);
    expect(r.items.map((i) => i.board)).toEqual(Array.from({ length: 24 }, (_, i) => 11 + i));
    for (const i of r.items) expect(i.x + i.width / 2 <= r.width && i.y + i.height / 2 <= r.height).toBe(true);
    const more = addRows(r, 1, 2, 35, () => `i${n++}`);
    expect(more.items[24].y).toBeGreaterThan(more.items[23].y);
  });
  it("a new piece covers no other", () => {
    let r = addRows(room(), 1, 4, 1, () => `i${n++}`);
    for (let k = 0; k < 6; k++) {
      const at = freeSpot(r, { width: 20, height: 10 });
      for (const i of r.items) expect(Math.abs(i.x - at.x) >= (i.width + 20) / 2 || Math.abs(i.y - at.y) >= (i.height + 10) / 2).toBe(true);
      r = { ...r, items: [...r.items, { id: `i${n++}`, kind: "label", ...at, width: 20, height: 10, rotation: 0 }] };
    }
    expect(freeSpot({ ...r, height: 20 }, { width: 90, height: 19 })).toEqual({ x: r.width / 2, y: 10 });
  });
  it("doubles, missing boards and a board's place", () => {
    const a = addRows(room(), 1, 3, 1, () => `i${n++}`);
    const layout = { rooms: [a, { ...addRows(room(), 1, 1, 3, () => `i${n++}`), id: "s", name: "Nebenraum" }] };
    expect(doubleBoards(layout)).toEqual([3]);
    expect(boardsWithoutTable(layout, [1, 2, 3, 4, 5, 5])).toEqual([4, 5]);
    expect(placeOf(layout, 1)).toEqual({ roomId: "r", room: "Saal", across: "left", down: "top" });
    expect(placeOf(layout, 9)).toBeNull();
  });
});

describe("reports", () => {
  it("a delay beyond the grace period is pointed out", () => expect([exceedsGrace(30, 30), exceedsGrace(31, 30), exceedsGrace(99, null)]).toEqual([false, true, false]));
  it("cancelling and leaving need the confirmation", () => {
    expect(playerReportSchema.safeParse({ kind: "CANCEL", playerId: "p", gameId: "g" }).success).toBe(false);
    expect(playerReportSchema.safeParse({ kind: "WITHDRAW", playerId: "p", confirmed: false }).success).toBe(false);
    expect(playerReportSchema.safeParse({ kind: "WITHDRAW", playerId: "p", confirmed: true }).success).toBe(true);
  });
});
