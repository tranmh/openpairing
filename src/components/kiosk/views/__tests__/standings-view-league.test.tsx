import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { KioskStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { KioskStandingsView } from "../standings-view";

/**
 * The kiosk team table of a league division (team leagues, Phase 6 item 8):
 * beside zones and notes, the tiebreak columns by name in a legend and the
 * withdrawn team's muted row — only when the snapshot says it is a
 * division's (`leagueDivision`); any other team table renders as before.
 * Translations: the global key-only mock (src/test/setup-intl.ts).
 */

const TEAM: Extract<KioskStandingsSnapshot, { variant: "team" }> = {
  variant: "team",
  tournamentName: "Division A",
  tournamentType: "RR_TEAM",
  ratedFide: false,
  fideRatingType: "STANDARD",
  round: 3,
  totalRounds: 7,
  rows: [
    { rank: 1, teamId: "a", name: "Rooks", shortName: null, averageRating: 2000, matchPoints: 6, gamePoints: 9, tiebreaks: [{ type: "TEAM_GAME_POINTS", value: 9 }, { type: "TEAM_BERLIN", value: 20 }], zone: "PROMOTION" },
    { rank: 2, teamId: "b", name: "Knights", shortName: null, averageRating: 1900, matchPoints: 0, gamePoints: 3, tiebreaks: [{ type: "TEAM_GAME_POINTS", value: 3 }, { type: "TEAM_BERLIN", value: 6 }], withdrawn: true },
  ],
  tiebreakColumns: [
    { type: "TEAM_GAME_POINTS", abbreviation: "GP" },
    { type: "TEAM_BERLIN", abbreviation: "BCT" },
  ],
  leagueDivision: true,
  updatedAt: "2027-01-17T12:00:00.000Z",
};

describe("kiosk team table of a league division", () => {
  it("names the tiebreak columns in a legend and mutes a withdrawn team's row", () => {
    const html = renderToStaticMarkup(<KioskStandingsView snapshot={TEAM} />);
    expect(html).toContain('data-testid="kiosk-tiebreak-legend"');
    expect(html).toContain("kiosk.tiebreakLegend");
    expect(html).toContain("tiebreak.abbreviations.GAME_POINTS = tiebreak.labels.GAME_POINTS · tiebreak.abbreviations.TEAM_BERLIN = tiebreak.labels.TEAM_BERLIN");
    const rowClasses = [...html.matchAll(/<tr class="([^"]*)"/g)].map((m) => m[1].split(" "));
    expect(rowClasses).toHaveLength(2);
    expect(rowClasses[0]).not.toContain("row-withdrawn");
    expect(rowClasses[1]).toContain("row-withdrawn");
    // The zones keep their legend.
    expect(html).toContain("league.zones.legend");
  });

  it("another team table: no tiebreak legend", () => {
    const { leagueDivision: _omit, ...plain } = TEAM;
    void _omit;
    const rows = plain.rows.map(({ withdrawn: _w, zone: _z, ...row }) => row);
    const html = renderToStaticMarkup(<KioskStandingsView snapshot={{ ...plain, rows }} />);
    expect(html).not.toContain("kiosk-tiebreak-legend");
    expect(html).not.toContain("row-withdrawn");
  });
});
