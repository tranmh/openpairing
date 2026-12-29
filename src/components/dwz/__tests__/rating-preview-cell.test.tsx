/// <reference types="vitest/globals" />
import { describe, it, expect } from "vitest";
import {
  RatingPreviewCell,
  anyPlayerHasRatingPreview,
} from "../rating-preview-cell";
import type { DwzSnapshot } from "@/lib/dwz/types";
import type { EloSnapshot } from "@/lib/fide/elo-change";
import type { RatingPreviewOrder, StandingsRow } from "@/lib/tiebreak/types";

// Walk a returned React element tree and collect its text content in order.
// Function-component elements are invoked so their output is included.
function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") {
    return textOf((el.type as (p: unknown) => unknown)(el.props ?? {}));
  }
  return textOf((el.props as { children?: unknown } | undefined)?.children);
}

const dwz = (over: Partial<DwzSnapshot> = {}): DwzSnapshot => ({
  ratingOld: 2241,
  ratingNew: 2229,
  delta: -12,
  gamesCounted: 13,
  indexNew: 13,
  E: 30,
  We: 11.6,
  W: 11,
  isFirstDwz: false,
  insufficient: false,
  ...over,
});

const elo = (over: Partial<EloSnapshot> = {}): EloSnapshot => ({
  ratingOld: 2174,
  ratingNew: 2182,
  delta: 8,
  deltaRaw: 8.4,
  gamesCounted: 8,
  W: 6,
  We: 5.6,
  K: 10,
  insufficient: false,
  ...over,
});

function render(
  dwzSnap: DwzSnapshot | undefined,
  eloSnap: EloSnapshot | undefined,
  order: RatingPreviewOrder,
): string {
  return textOf(
    RatingPreviewCell({ dwz: dwzSnap, elo: eloSnap, order }) as unknown,
  );
}

describe("RatingPreviewCell", () => {
  it("ELO_FIRST: Elo change appears before DWZ change", () => {
    const out = render(dwz(), elo(), "ELO_FIRST");
    expect(out).toContain("Elo 2174 → 2182 (+8)");
    expect(out).toContain("DWZ 2241 → 2229 (-12)");
    expect(out.indexOf("Elo")).toBeLessThan(out.indexOf("DWZ"));
  });

  it("DWZ_FIRST: DWZ change appears before Elo change", () => {
    const out = render(dwz(), elo(), "DWZ_FIRST");
    expect(out.indexOf("DWZ")).toBeLessThan(out.indexOf("Elo"));
  });

  it("only Elo present → shows just the Elo line", () => {
    const out = render(dwz({ insufficient: true }), elo(), "ELO_FIRST");
    expect(out).toContain("Elo 2174 → 2182 (+8)");
    expect(out).not.toContain("DWZ");
  });

  it("only DWZ present → shows just the DWZ line", () => {
    const out = render(dwz(), elo({ insufficient: true }), "DWZ_FIRST");
    expect(out).toContain("DWZ 2241 → 2229 (-12)");
    expect(out).not.toContain("Elo");
  });

  it("neither present → em dash", () => {
    const out = render(
      dwz({ insufficient: true }),
      elo({ insufficient: true }),
      "ELO_FIRST",
    );
    expect(out).toBe("—");
  });

  it("first-DWZ shows a single provisional number, no arrow", () => {
    const out = render(
      dwz({ isFirstDwz: true, ratingOld: 0, ratingNew: 2050, delta: 2050 }),
      undefined,
      "DWZ_FIRST",
    );
    expect(out).toContain("DWZ 2050");
    expect(out).not.toContain("→");
  });
});

describe("anyPlayerHasRatingPreview", () => {
  const row = (over: Partial<StandingsRow>): StandingsRow => ({
    rank: 1,
    playerId: "p",
    name: "P",
    rating: 2000,
    currentRating: 2000,
    startingRank: 1,
    score: 0,
    tiebreaks: [],
    ...over,
  });

  it("true when a player has a usable Elo preview", () => {
    expect(anyPlayerHasRatingPreview([row({ elo: elo() })])).toBe(true);
  });

  it("true when a player has a usable DWZ preview", () => {
    expect(anyPlayerHasRatingPreview([row({ dwz: dwz() })])).toBe(true);
  });

  it("false when all previews are insufficient/absent", () => {
    expect(
      anyPlayerHasRatingPreview([
        row({ dwz: dwz({ insufficient: true }), elo: elo({ insufficient: true }) }),
        row({}),
      ]),
    ).toBe(false);
  });
});
