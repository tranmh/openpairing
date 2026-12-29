/**
 * Zones in the crosstable and the two-column standings reports (team
 * leagues; the Phase 6 open item closed by the review fixes): one rule for
 * every report table (`reportTableZones`), the marker with its text and the
 * legend — and nothing for a table without zones.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { reportTableZones } from "@/lib/league/report-zones";
import { CrosstableReport } from "../crosstable-report";
import { Standings2ColReport } from "../standings-2col-report";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import type { TeamCrosstableRow } from "@/lib/reports/crosstable";

const tournament = { name: "Oberliga", type: "RR_TEAM", dateFrom: null, dateTo: null, location: null };
const ranks = [
  { teamId: "a", rank: 1 },
  { teamId: "b", rank: 2 },
  { teamId: "c", rank: 3 },
  { teamId: "d", rank: 4 },
];
const SLOTS = { promotionSlots: 1, relegationSlots: 1 };
const single = { type: "RR_TEAM", multiStage: false, bracketRanked: false };

// `useTranslations` answers "namespace.key" in unit tests (the global next-intl mock).
const render = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("reportTableZones", () => {
  it("a division's own table with slots: one mark per team", () => {
    const zones = reportTableZones(ranks, SLOTS, single)!;
    expect(zones.get("a")?.zone).toBe("PROMOTION");
    expect(zones.get("d")?.zone).toBe("RELEGATION");
    expect(zones.get("b")?.zone).toBeNull();
  });

  it("no slots, a later stage, a bracket, an individual table: none", () => {
    expect(reportTableZones(ranks, { promotionSlots: 0, relegationSlots: null }, single)).toBeUndefined();
    expect(reportTableZones(ranks, undefined, single)).toBeUndefined();
    expect(reportTableZones(ranks, SLOTS, { ...single, multiStage: true })).toBeUndefined();
    expect(reportTableZones(ranks, SLOTS, { type: "KNOCKOUT_TEAM", multiStage: false, bracketRanked: true })).toBeUndefined();
    expect(reportTableZones(ranks, SLOTS, { ...single, type: "SWISS" })).toBeUndefined();
  });
});

const teamRows: TeamCrosstableRow[] = ranks.map((r, i) => ({
  rank: r.rank,
  teamId: r.teamId,
  name: `Team ${r.teamId.toUpperCase()}`,
  matchPoints: 6 - 2 * i,
  gamePoints: 8 - i,
  deducted: false,
  cells: ranks.map((_, j) => (i === j ? null : { results: [] })),
})) as unknown as TeamCrosstableRow[];

const standings: TeamStandingsResult = {
  rows: ranks.map((r, i) => ({ ...r, name: `Team ${r.teamId.toUpperCase()}`, matchPoints: 6 - 2 * i, gamePoints: 8 - i, averageRating: 0, tiebreaks: [] })),
  tiebreakColumns: [],
} as unknown as TeamStandingsResult;

describe("the crosstable and two-column standings reports", () => {
  const zones = reportTableZones(ranks, SLOTS, single);

  it("the crosstable: the markers with their text and the legend", () => {
    const html = render(<CrosstableReport tournament={tournament} rows={[]} teamRows={teamRows} isTeam zones={zones} />);
    expect(html).toContain("league.zones.promotion");
    expect(html).toContain("league.zones.relegation");
    expect(html).toContain("league.zones.legend");
    expect(html).toContain("border-l-emerald-600");
  });

  it("the two-column standings: the markers in both halves and the legend", () => {
    const html = render(<Standings2ColReport tournament={tournament} roundNumber={3} standings={null} teamStandings={standings} isTeam zones={zones} />);
    expect(html).toContain("border-l-emerald-600");
    expect(html).toContain("border-l-red-600");
    expect(html).toContain("league.zones.legend");
  });

  it("without zones: no marker, no legend", () => {
    const html = render(<CrosstableReport tournament={tournament} rows={[]} teamRows={teamRows} isTeam />);
    expect(html).not.toContain("league.zones.legend");
    expect(html).not.toContain("border-l-");
    const two = render(<Standings2ColReport tournament={tournament} roundNumber={3} standings={null} teamStandings={standings} isTeam />);
    expect(two).not.toContain("league.zones.legend");
  });
});
