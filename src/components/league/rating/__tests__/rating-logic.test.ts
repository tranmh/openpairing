import { changeLabel, ratingTicks, resultOf } from "../rating-logic";

describe("club rating screens", () => {
  test.each([
    ["WHITE", "won", "WHITE_WIN"],
    ["WHITE", "lost", "BLACK_WIN"],
    ["BLACK", "won", "BLACK_WIN"],
    ["BLACK", "lost", "WHITE_WIN"],
    ["BLACK", "drawn", "DRAW"],
  ] as const)("%s %s → %s", (colour, outcome, result) => {
    expect(resultOf(colour, outcome)).toBe(result);
  });

  test("the change is the difference of the shown ratings", () => {
    expect([changeLabel(1500, 1510), changeLabel(1500.4, 1500.2), changeLabel(1500, 1491.6)]).toEqual(["+10", "±0", "−8"]);
  });

  test.each([[[1500]], [[1500, 1510]], [[1480, 1733]], [[100, 2900]]])("axis lines enclose %j", (values) => {
    const ticks = ratingTicks(values);
    expect(ticks[0]).toBeLessThanOrEqual(Math.min(...values));
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(Math.max(...values));
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThanOrEqual(6);
  });
});
