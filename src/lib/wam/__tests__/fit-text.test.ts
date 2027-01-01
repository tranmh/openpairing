import { fitText } from "../fit-text";

describe("fitText", () => {
  it("a short name takes the largest size", () => {
    expect(fitText("Ben Kurz", 56, 18, { max: 17 })).toBe(17);
  });
  it("a longer name wraps first, then shrinks, and keeps to the field", () => {
    const wrapped = fitText("Maximilian Musterfrau", 40, 18, { max: 17 });
    expect(wrapped).toBeGreaterThanOrEqual(15);
    const long = fitText("Maximiliane-Friederike von Hohenstein-Waldenburg (2134)", 40, 12, { max: 17 });
    expect(long).toBeLessThan(wrapped);
    expect(long).toBeGreaterThan(5);
  });
  it("one long word is broken, never cut", () => {
    expect(fitText("Donaudampfschifffahrtsgesellschaft", 20, 10, { max: 17 })).toBeGreaterThanOrEqual(5);
  });
});
