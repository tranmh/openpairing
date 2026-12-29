import { describe, expect, it } from "vitest";
import { bergerPositions, bergerSize, drawByLot, drawNumbersRefusal } from "../draw-numbers";

const t = (id: string, drawNumber: number | null = null) => ({ id, drawNumber });

describe("bergerPositions", () => {
  it("without draw numbers the positions are the sort order (unchanged behaviour)", () => {
    const r = bergerPositions([t("a"), t("b"), t("c"), t("d")]);
    expect(r.ok && [...r.byPosition].map(([p, x]) => `${p}${x.id}`)).toEqual(["1a", "2b", "3c", "4d"]);
    expect(r.ok && r.byePosition).toBeNull();
  });

  it("a draw number fixes the position, the others fill the free numbers in order", () => {
    const r = bergerPositions([t("a"), t("b", 1), t("c"), t("d", 3)]);
    expect(r.ok && Object.fromEntries([...r.byPosition].map(([p, x]) => [p, x.id]))).toEqual({ 1: "b", 2: "a", 3: "d", 4: "c" });
  });

  it("an odd field leaves the highest free number as the bye", () => {
    const plain = bergerPositions([t("a"), t("b"), t("c")]);
    expect(plain.ok && [plain.size, plain.byePosition]).toEqual([4, 4]);
    const taken = bergerPositions([t("a", 4), t("b"), t("c")]);
    expect(taken.ok && taken.byePosition).toBe(3);
  });

  it("refuses a number outside the table or taken twice", () => {
    expect(drawNumbersRefusal([t("a", 5), t("b"), t("c"), t("d")])).toMatchObject({ code: "DRAW_NUMBER_OUT_OF_RANGE", params: { max: 4 } });
    expect(drawNumbersRefusal([t("a", 2), t("b", 2), t("c")])).toMatchObject({ code: "DRAW_NUMBER_TAKEN", params: { teamId: "b" } });
    expect(drawNumbersRefusal([t("a", 4), t("b"), t("c")])).toBeNull();
    expect(bergerSize(7)).toBe(8);
  });
});

describe("drawByLot", () => {
  it("is a permutation of 1..n", () => {
    let seed = 42;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const drawn = drawByLot(["a", "b", "c", "d", "e"], random);
    expect([...drawn.values()].sort()).toEqual([1, 2, 3, 4, 5]);
    expect([...drawn.keys()]).toEqual(["a", "b", "c", "d", "e"]);
  });
});
