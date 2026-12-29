import { describe, it, expect } from "vitest";
import {
  buildStageTabs,
  categoryChipHref,
  stageTabHref,
  withQuery,
} from "../stage-tabs-model";

/**
 * The query-string contract of the stage tab strip and the category chips.
 * The pages' use of it (which parameters each tab carries) is rendered in
 * src/app/public/tournaments/[slugOrId]/__tests__/stage-tab-links.test.tsx;
 * the RSC boundary of the model module is pinned in
 * stage-tabs-model.source-text.test.ts.
 */

describe("buildStageTabs", () => {
  const STAGES = [
    { id: "s0", name: "Vorrunde", isPlayoff: false },
    { id: "sp", name: "Stichkampf", isPlayoff: true },
    { id: "s1", name: "Endrunde", isPlayoff: false },
  ];

  it("one tab per stage, in order, with the caller's hrefs", () => {
    const items = buildStageTabs({ stages: STAGES, hrefFor: (k) => `/x?stage=${k}` });
    expect(items.map((i) => [i.key, i.label, i.href])).toEqual([
      ["s0", "Vorrunde", "/x?stage=s0"],
      ["sp", "Stichkampf", "/x?stage=sp"],
      ["s1", "Endrunde", "/x?stage=s1"],
    ]);
    expect(items[1].isPlayoff).toBe(true);
    expect(items[0].isPlayoff).toBeUndefined();
  });

  it("appends the Endstand tab only when the caller supplies its label", () => {
    expect(
      buildStageTabs({ stages: STAGES, hrefFor: (k) => `/x?stage=${k}` }).map((i) => i.key),
    ).not.toContain("final");
    expect(
      buildStageTabs({
        stages: STAGES,
        hrefFor: (k) => `/x?stage=${k}`,
        finalLabel: "Endstand",
      }).at(-1),
    ).toEqual({ key: "final", label: "Endstand", href: "/x?stage=final" });
  });
});

describe("withQuery", () => {
  it("keeps insertion order and drops empty values", () => {
    expect(withQuery("/p", { a: "1", b: undefined, c: 2, d: null, e: "" })).toBe(
      "/p?a=1&c=2",
    );
  });

  it("returns a bare path when nothing survives", () => {
    expect(withQuery("/p", { a: undefined })).toBe("/p");
  });

  it("encodes values (a category id is opaque, a stage id is a cuid)", () => {
    expect(withQuery("/p", { category: "a b&c" })).toBe("/p?category=a%20b%26c");
  });

  it("keeps 0 — a falsy value that is a real round number", () => {
    expect(withQuery("/p", { round: 0 })).toBe("/p?round=0");
  });
});

describe("stageTabHref (M8 — a stage tab must not drop the visitor's context)", () => {
  it("carries the sub-view and the category over to the new stage", () => {
    expect(
      stageTabHref({
        path: "/public/tournaments/x",
        stageKey: "s1",
        view: "description",
        category: "c1",
      }),
    ).toBe("/public/tournaments/x?stage=s1&view=description&category=c1");
  });

  it("emits only ?stage= when there is nothing else to preserve", () => {
    expect(stageTabHref({ path: "/p", stageKey: "s1" })).toBe("/p?stage=s1");
  });

  it("never carries the round over — round numbers are pipeline-global", () => {
    // "Runde 5" of the qualifier is not a round of the final; carrying it would
    // land the visitor on an empty table.
    const href = stageTabHref({ path: "/p", stageKey: "s1", category: "c1" });
    expect(href).not.toContain("round=");
  });

  it("the Endstand tab is just another stage key", () => {
    expect(stageTabHref({ path: "/p", stageKey: "final", category: "c1" })).toBe(
      "/p?stage=final&category=c1",
    );
  });
});

describe("categoryChipHref (M4 — a category chip must not drop the stage)", () => {
  it("keeps the stage the visitor is reading", () => {
    expect(
      categoryChipHref({ path: "/p", round: 5, category: "c1", stage: "s1" }),
    ).toBe("/p?round=5&category=c1&stage=s1");
  });

  it("the 'overall' chip keeps the stage too, it just has no category", () => {
    expect(categoryChipHref({ path: "/p", round: 5, stage: "s1" })).toBe(
      "/p?round=5&stage=s1",
    );
  });

  it("a classic (single-stage) tournament produces the pre-M4 URLs verbatim", () => {
    // The zero-change guarantee: no stage → the exact strings the page used to
    // build by hand, so nothing about a classic tournament's links moves.
    expect(categoryChipHref({ path: "/p", round: 5 })).toBe("/p?round=5");
    expect(categoryChipHref({ path: "/p", round: 5, category: "c1" })).toBe(
      "/p?round=5&category=c1",
    );
  });
});

describe("both directions round-trip (M4 + M8 together)", () => {
  it("stage → category → stage keeps the category and the stage", () => {
    const afterStageClick = stageTabHref({
      path: "/p",
      stageKey: "s1",
      category: "c1",
    });
    expect(afterStageClick).toBe("/p?stage=s1&category=c1");

    // The visitor now clicks a different category chip on that stage's table.
    const afterCategoryClick = categoryChipHref({
      path: "/p",
      round: 3,
      category: "c2",
      stage: "s1",
    });
    expect(afterCategoryClick).toContain("stage=s1");
    expect(afterCategoryClick).toContain("category=c2");

    // …and then a different stage tab: the category survives, the round resets.
    const backToStages = stageTabHref({ path: "/p", stageKey: "s0", category: "c2" });
    expect(backToStages).toBe("/p?stage=s0&category=c2");
  });
});
