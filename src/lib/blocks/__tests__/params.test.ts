import { describe, expect, it } from "vitest";
import { roundList } from "../params";

describe("roundList", () => {
  it("names each round once, ascending, comma-joined", () => {
    expect(roundList([3, 1, 3, 2])).toBe("1, 2, 3");
  });

  it("is empty for no rounds", () => {
    expect(roundList([])).toBe("");
  });
});
