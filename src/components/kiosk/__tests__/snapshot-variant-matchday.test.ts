import { describe, it, expect } from "vitest";
import { isKnownSnapshot } from "../snapshot-variant";

/** The match day view's variants are known to this bundle (team leagues, Phase 6 item 8). */
describe("isKnownSnapshot: matchday", () => {
  const view = { kind: "builtin", token: "matchday" } as const;

  it.each(["matchday", "empty", "unsupported"])("%s is drawn", (variant) => {
    expect(isKnownSnapshot(view, { variant })).toBe(true);
  });

  it("a later variant asks for a reload", () => {
    expect(isKnownSnapshot(view, { variant: "grouped" })).toBe(false);
    expect(isKnownSnapshot(view, {})).toBe(false);
  });
});
