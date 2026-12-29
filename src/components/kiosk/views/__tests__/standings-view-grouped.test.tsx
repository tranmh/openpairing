import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { KioskStandingsView } from "../standings-view";
import type { KioskStandingsSnapshot } from "@/lib/kiosk/snapshots";

/**
 * The kiosk standings view of a grouped stage (open issues A12): one table per
 * group, the group's label as its heading (stacked like the WAM groups), ranks
 * restarting in every group; each table is named by its heading.
 */

const BASE = {
  tournamentName: "Group Open",
  tournamentType: "ROUND_ROBIN" as const,
  ratedFide: false,
  fideRatingType: "STANDARD",
  updatedAt: "2026-03-15T12:00:00.000Z",
  round: 2,
  totalRounds: 5,
  stageId: "s0",
  stageName: "Gruppenphase",
};

const INDIVIDUAL: KioskStandingsSnapshot = {
  ...BASE,
  variant: "grouped",
  kind: "individual",
  groups: [
    {
      groupId: "gA",
      index: 0,
      label: "Gruppe A",
      rows: [
        { rank: 1, playerId: "p1", name: "Anna", rating: 2100, score: 2, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 3 }], withdrawn: false },
        { rank: 2, playerId: "p4", name: "Dora", rating: 1700, score: 0, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 0 }], withdrawn: true },
      ],
      tiebreakColumns: [{ type: "SONNEBORN_BERGER", abbreviation: "SB" }],
    },
    {
      groupId: "gB",
      index: 1,
      label: "Gruppe B",
      rows: [
        { rank: 1, playerId: "p2", name: "Bert", rating: 1990, score: 1.5, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 1.25 }], withdrawn: false },
        { rank: 2, playerId: "p3", name: "Cleo", rating: 1800, score: 0.5, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 0.25 }], withdrawn: false },
      ],
      tiebreakColumns: [{ type: "SONNEBORN_BERGER", abbreviation: "SB" }],
      tiebreaksDroppedUnrated: true,
    },
  ],
};

const TEAM: KioskStandingsSnapshot = {
  ...BASE,
  tournamentType: "RR_TEAM",
  variant: "grouped",
  kind: "team",
  groups: [
    {
      groupId: "gA",
      index: 0,
      label: "Gruppe A",
      rows: [
        { rank: 1, teamId: "t1", name: "Rooks", shortName: null, averageRating: 2000, matchPoints: 2, gamePoints: 3, tiebreaks: [] },
        { rank: 2, teamId: "t3", name: "Bishops", shortName: null, averageRating: 1800, matchPoints: 0, gamePoints: 1, tiebreaks: [] },
      ],
      tiebreakColumns: [],
    },
    {
      groupId: "gB",
      index: 1,
      label: "Gruppe B",
      rows: [{ rank: 1, teamId: "t2", name: "Knights", shortName: null, averageRating: 1900, matchPoints: 0, gamePoints: 0, tiebreaks: [] }],
      tiebreakColumns: [],
    },
  ],
};

/** The group sections in document order: heading text, the table's name, the row names. */
function groupSections(html: string) {
  const sections = html.split('data-testid="kiosk-standings-group"').slice(1);
  return sections.map((section) => {
    const heading = /<h3[^>]*id="([^"]+)"[^>]*>([^<]*)</.exec(section);
    const labelledBy = /<table[^>]*aria-labelledby="([^"]+)"/.exec(section);
    const names = [...section.matchAll(/<td style="padding:18px 14px;font-weight:\d+">([^<]+)<\/td>/g)].map((m) => m[1]);
    const ranks = [...section.matchAll(/<span class="rank"[^>]*>(\d+)<\/span>/g)].map((m) => Number(m[1]));
    return { heading: heading?.[2], named: heading?.[1] === labelledBy?.[1] && Boolean(heading?.[1]), names, ranks };
  });
}


/** The opening tags of the group sections (`data-testid` given): none may carry its own name. */
function sectionTags(html: string, testId: string): string[] {
  return [...html.matchAll(new RegExp(`<section[^>]*data-testid="${testId}"[^>]*>`, "g"))].map((m) => m[0]);
}

describe("kiosk standings view: grouped stage", () => {
  it("individual: one table per group, headed by its label, ranks restarting", () => {
    const html = renderToStaticMarkup(<KioskStandingsView snapshot={INDIVIDUAL} />);
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Anna", "Dora"], ranks: [1, 2] },
      { heading: "Gruppe B", named: true, names: ["Bert", "Cleo"], ranks: [1, 2] },
    ]);
    // The stage on show is named above the groups; the dropped-tiebreak banner
    // belongs to the group whose tiebreaks were dropped.
    expect(html).toContain('data-testid="kiosk-stage-name"');
    expect(html.split('data-testid="kiosk-standings-group"')[2]).toContain("standings.tiebreakDroppedUnratedPresent");
    expect(html.split('data-testid="kiosk-standings-group"')[1]).not.toContain("standings.tiebreakDroppedUnratedPresent");
    // The withdrawn row keeps its muted class.
    expect(html).toMatch(/<tr class="lead row-withdrawn"><td class="num"[^>]*><span class="rank"[^>]*>2<\/span><\/td><td[^>]*>Dora/);
  });

  it("team: one team table per group", () => {
    const html = renderToStaticMarkup(<KioskStandingsView snapshot={TEAM} />);
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Rooks", "Bishops"], ranks: [1, 2] },
      { heading: "Gruppe B", named: true, names: ["Knights"], ranks: [1] },
    ]);
    expect(html).toContain("kiosk.mp");
  });

  it("each group is named once: the table by its heading, the section not again (review finding 8)", () => {
    for (const snapshot of [INDIVIDUAL, TEAM]) {
      const tags = sectionTags(renderToStaticMarkup(<KioskStandingsView snapshot={snapshot} />), "kiosk-standings-group");
      expect(tags).toHaveLength(2);
      for (const tag of tags) expect(tag).not.toContain("aria-labelledby");
    }
  });

  it("no group with a row: the empty state", () => {
    const html = renderToStaticMarkup(<KioskStandingsView snapshot={{ ...INDIVIDUAL, groups: [] }} />);
    expect(html).toContain("kiosk.noStandingsYet");
    expect(html).not.toContain("kiosk-standings-group");
  });
});
