// Bulk print decides per `type[:round]` entry whether to render the report
// view. Round-specific types (REPORT_TYPES[].roundSpecific, the single source)
// render only when the entry carries a round; the decision is the JSX
// expression `entry.round && view.render(...)`, so a round of 0 or NaN prints
// "0" / "NaN" into the entry's wrapper. That quirk is pinned here, not fixed.
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The registry imports the async report views, which reach the DB and the
// calculators; nothing here renders them.
vi.mock("@/lib/db", () => ({ db: {} }));

import { REPORT_TYPES, type ReportType } from "@/lib/reports/format";
import { REPORT_VIEWS } from "../_views/registry";
import { renderBulkEntry } from "../_views/bulk-entry";
import type { ReportViewContext, ReportViewTarget } from "../_views/context";

const ROUND_SPECIFIC = [
  "game-protocols",
  "match-protocols",
  "pairings",
  "results",
  "standings",
  "standings-2col",
];
const SINGLE_ONLY = ["name-cards"];
const RENDERED = "rendered";

const ctx = {} as ReportViewContext;
const target = (round: number | undefined): ReportViewTarget => ({
  mode: "bulk",
  round,
  roundData: undefined,
  columns: undefined,
});
const stubView = (type: ReportType) => ({
  ...REPORT_VIEWS[type],
  render: vi.fn(() => RENDERED),
});

describe("renderBulkEntry", () => {
  it("gates on exactly the round-specific report types", () => {
    expect(REPORT_TYPES.filter((r) => r.roundSpecific).map((r) => r.key).sort()).toEqual(
      ROUND_SPECIFIC,
    );
  });

  describe.each(REPORT_TYPES.map((r) => r.key))("%s", (type) => {
    it.each([
      ["present", 3],
      ["missing", undefined],
      ["0", 0],
      ["NaN", NaN],
    ] as const)("round %s", (_label, round) => {
      const view = stubView(type);
      const out = renderBulkEntry(type, view, ctx, target(round));
      if (SINGLE_ONLY.includes(type)) {
        expect(out).toBe(false);
        expect(view.render).not.toHaveBeenCalled();
      } else if (ROUND_SPECIFIC.includes(type) && !round) {
        // The falsy round itself is the result (Object.is: NaN is NaN).
        expect(out).toBe(round);
        expect(view.render).not.toHaveBeenCalled();
      } else {
        expect(out).toBe(RENDERED);
        expect(view.render).toHaveBeenCalledWith(ctx, target(round));
      }
    });
  });

  it("renders nothing for an unknown type (no view)", () => {
    expect(renderBulkEntry("constructor", undefined, ctx, target(1))).toBeUndefined();
  });

  it("prints a round of 0 or NaN as text into the entry wrapper", () => {
    const markup = (round: number | undefined) =>
      renderToStaticMarkup(<div>{renderBulkEntry("pairings", stubView("pairings"), ctx, target(round))}</div>);
    expect(markup(0)).toBe("<div>0</div>");
    expect(markup(NaN)).toBe("<div>NaN</div>");
    expect(markup(undefined)).toBe("<div></div>");
    expect(markup(2)).toBe("<div>rendered</div>");
  });

  it("keeps no view-level copy of roundSpecific", () => {
    for (const [type, view] of Object.entries(REPORT_VIEWS)) {
      expect(Object.hasOwn(view, "bulkRequiresRound"), type).toBe(false);
    }
  });
});
