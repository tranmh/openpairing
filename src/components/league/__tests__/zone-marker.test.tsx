import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ZoneLegend, ZoneMarker, zoneMarksByTeam, zoneRowClass } from "../zone-marker";

const labels = { promotion: "Promotion zone", relegation: "Relegation zone", undecided: "undecided", legendTitle: "Zones" };
const rows = [
  { teamId: "a", rank: 1 },
  { teamId: "b", rank: 2 },
  { teamId: "c", rank: 3 },
  { teamId: "d", rank: 3 },
  { teamId: "e", rank: 5, withdrawn: true },
];

describe("zone markers", () => {
  it("marks the zones by team id; none without slots", () => {
    const marks = zoneMarksByTeam(rows, { promotionSlots: 1, relegationSlots: 1 });
    expect(marks.get("a")).toEqual({ zone: "PROMOTION", undecided: false });
    expect(marks.get("b")?.zone).toBeNull();
    // c and d share 3rd across the border of the one relegation place; the
    // withdrawn e goes down in addition (SVW WTO § 11 (3), league WTO port phase 6).
    expect(marks.get("c")).toEqual({ zone: "RELEGATION", undecided: true });
    expect(marks.get("e")).toEqual({ zone: "RELEGATION", undecided: false });
    expect(zoneMarksByTeam(rows, { promotionSlots: 0, relegationSlots: null }).size).toBe(0);
    expect(zoneMarksByTeam(rows, null).size).toBe(0);
  });

  it("never colour alone: a text alternative and a title; the legend names the marks shown", () => {
    const html = renderToStaticMarkup(<ZoneMarker mark={{ zone: "RELEGATION", undecided: true }} labels={labels} />);
    expect(html).toContain('<span class="sr-only">Relegation zone (undecided)</span>');
    expect(html).toContain('title="Relegation zone (undecided)"');
    expect(renderToStaticMarkup(<ZoneMarker mark={{ zone: null, undecided: false }} labels={labels} />)).toBe("");
    expect(zoneRowClass({ zone: "PROMOTION", undecided: false })).toContain("border-l");
    expect(zoneRowClass(undefined)).toBe("");

    const legend = renderToStaticMarkup(<ZoneLegend marks={new Map([["a", { zone: "PROMOTION" as const, undecided: false }]])} labels={labels} />);
    expect(legend).toContain("Promotion zone");
    expect(legend).not.toContain("Relegation zone");
    expect(renderToStaticMarkup(<ZoneLegend marks={new Map()} labels={labels} />)).toBe("");
  });
});
