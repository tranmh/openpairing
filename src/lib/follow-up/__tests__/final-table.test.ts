/** The final table and the board blocks (docs/plans/one-tournament-stages-weights-profile.md, 1.2). */
import { planBoardOffsets, type StageSeats } from "../board-offsets";
import { buildFinalTable, type StageResult } from "../final-table";

const field = (ids: string[], ranks = ids.map((_, i) => i + 1)) => ids.map((id, i) => ({ id, name: id.replace(/^.*:/, ""), rank: ranks[i], place: i + 1, group: null }));
const stage = (id: string, entrants: StageResult["entrants"], next: StageResult["next"] = []): [string, StageResult] => [id, { id, name: id, entrants, next, over: true }];
const same = (prefix: string, ids: string[]) => Object.fromEntries(ids.map((id) => [id, `${prefix}:${id}`]));
const show = (rows: ReturnType<typeof buildFinalTable>) => rows.map((r) => `${r.place} ${r.name}`);

it("the first final's places, then the second's from its winner on", () => {
  const all = ["a", "b", "c", "d", "e", "f", "g"];
  const rows = buildFinalTable(
    new Map([
      stage("first", field(all), [{ stageId: "swiss", entrants: same("s", ["e", "f", "g"]) }, { stageId: "ko", entrants: same("k", ["a", "b", "c", "d"]) }]),
      stage("ko", field(["k:b", "k:a", "k:c", "k:d"], [1, 2, 3, 3])),
      stage("swiss", field(["s:g", "s:e", "s:f"])),
    ]),
    "first",
  );
  expect(show(rows)).toEqual(["1 b", "2 a", "3 c", "3 d", "5 g", "6 e", "7 f"]);
});

it("who went no further stands between the finals by place; a replacement is in, the replaced one right behind the final", () => {
  const rows = buildFinalTable(
    new Map([
      stage("first", field(["a", "b", "c", "d", "e"]), [{ stageId: "final", entrants: same("x", ["a", "b"]) }, { stageId: "small", entrants: same("y", ["d", "e"]) }]),
      stage("final", field(["x:guest", "x:b"])),
      stage("small", field(["y:e", "y:d"])),
    ]),
    "first",
  );
  expect(show(rows)).toEqual(["1 guest", "2 b", "3 a", "4 c", "5 e", "6 d"]);
});

it("groups: by place, then by points of the possible ones", () => {
  const g = (id: string, group: number, place: number, points: number, possible: number) => ({ id, name: id, rank: place, place, group, points, possible });
  const rows = buildFinalTable(new Map([stage("first", [g("a1", 0, 1, 3, 4), g("a2", 0, 2, 2, 4), g("b1", 1, 1, 5, 5), g("b2", 1, 2, 2.5, 5)])]), "first");
  expect(show(rows)).toEqual(["1 b1", "2 a1", "3 a2", "3 b2"]);
});

it("finals played at once have their own boards; one that has begun keeps its numbers", () => {
  const s = (id: string, number: number, boards: number, sourceId = "main", more: Partial<StageSeats> = {}): StageSeats => ({ id, sourceId, number, boards, offset: null, started: false, ...more });
  expect([...planBoardOffsets([s("a", 2, 4), s("b", 3, 6), s("a1", 4, 2, "a")])]).toEqual([["a", 0], ["b", 4], ["a1", 10]]);
  // After "a" only: its boards are free again.
  expect(planBoardOffsets([s("a", 2, 4), s("a1", 3, 2, "a")]).get("a1")).toBe(0);
  expect([...planBoardOffsets([s("a", 2, 4, "main", { started: true }), s("b", 3, 6)])]).toEqual([["b", 4]]);
});
