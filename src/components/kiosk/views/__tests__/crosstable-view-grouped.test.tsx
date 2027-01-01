import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { KioskCrosstableView } from "../crosstable-view";
import type { KioskCrosstableSnapshot } from "@/lib/kiosk/snapshots";

/**
 * The kiosk crosstable view of a grouped stage (open issues A12): one
 * crosstable per group, its columns the group's own entrants, the group's
 * label as its heading.
 */

const BASE = {
  tournamentName: "Group Open",
  tournamentType: "ROUND_ROBIN" as const,
  updatedAt: "2026-03-15T12:00:00.000Z",
  round: 2,
  stageName: "Gruppenphase",
};

const INDIVIDUAL: KioskCrosstableSnapshot = {
  ...BASE,
  variant: "grouped",
  kind: "individual",
  groups: [
    {
      groupId: "gA",
      index: 0,
      label: "Gruppe A",
      rows: [
        { playerId: "p1", name: "Anna", rating: 2100, rank: 1, score: 1, cells: [null, { results: [{ score: "1", roundNumber: 1 }] }] },
        { playerId: "p4", name: "Dora", rating: 1700, rank: 2, score: 0, cells: [{ results: [{ score: "0", roundNumber: 1 }] }, null] },
      ],
    },
    {
      groupId: "gB",
      index: 1,
      label: "Gruppe B",
      rows: [
        { playerId: "p2", name: "Bert", rating: 1990, rank: 1, score: 0.5, cells: [null, { results: [{ score: "½", roundNumber: 1 }] }, { results: [] }] },
        { playerId: "p3", name: "Cleo", rating: 1800, rank: 2, score: 0.5, cells: [{ results: [{ score: "½", roundNumber: 1 }] }, null, { results: [] }] },
        { playerId: "p5", name: "Emil", rating: 1600, rank: 3, score: 0, cells: [{ results: [] }, { results: [] }, null] },
      ],
    },
  ],
};

const TEAM: KioskCrosstableSnapshot = {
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
        { teamId: "t1", name: "Rooks", rank: 1, matchPoints: 2, gamePoints: 3, cells: [null, { results: [{ homeScore: 3, awayScore: 1, roundNumber: 1 }] }] },
        { teamId: "t3", name: "Bishops", rank: 2, matchPoints: 0, gamePoints: 1, cells: [{ results: [{ homeScore: 1, awayScore: 3, roundNumber: 1 }] }, null] },
      ],
    },
    {
      groupId: "gB",
      index: 1,
      label: "Gruppe B",
      rows: [{ teamId: "t2", name: "Knights", rank: 1, matchPoints: 0, gamePoints: 0, cells: [null] }],
    },
  ],
};

/** The group sections: heading, whether the table is named by it, row names, column count. */
function groupSections(html: string) {
  return html
    .split('data-testid="kiosk-crosstable-group"')
    .slice(1)
    .map((section) => {
      const heading = /<h3[^>]*id="([^"]+)"[^>]*>([^<]*)</.exec(section);
      const labelledBy = /<table[^>]*aria-labelledby="([^"]+)"/.exec(section);
      const names = [...section.matchAll(/<td style="padding:12px 12px;font-weight:\d+">([^<]+)<\/td>/g)].map((m) => m[1]);
      const columns = [...section.matchAll(/<th style="font-size:0.75rem;text-align:center;width:60px">/g)].length;
      return { heading: heading?.[2], named: Boolean(heading?.[1]) && heading?.[1] === labelledBy?.[1], names, columns };
    });
}


/** The opening tags of the group sections (`data-testid` given): none may carry its own name. */
function sectionTags(html: string, testId: string): string[] {
  return [...html.matchAll(new RegExp(`<section[^>]*data-testid="${testId}"[^>]*>`, "g"))].map((m) => m[0]);
}

describe("kiosk crosstable view: grouped stage", () => {
  it("individual: one crosstable per group, its own columns", () => {
    const html = renderToStaticMarkup(<KioskCrosstableView snapshot={INDIVIDUAL} />);
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Anna", "Dora"], columns: 2 },
      { heading: "Gruppe B", named: true, names: ["Bert", "Cleo", "Emil"], columns: 3 },
    ]);
  });

  it("team: one team crosstable per group", () => {
    const html = renderToStaticMarkup(<KioskCrosstableView snapshot={TEAM} />);
    expect(groupSections(html)).toEqual([
      { heading: "Gruppe A", named: true, names: ["Rooks", "Bishops"], columns: 2 },
      { heading: "Gruppe B", named: true, names: ["Knights"], columns: 1 },
    ]);
    expect(html).toContain("3-1");
  });

  it("each group is named once: the table by its heading, the section not again (review finding 8)", () => {
    for (const snapshot of [INDIVIDUAL, TEAM]) {
      const tags = sectionTags(renderToStaticMarkup(<KioskCrosstableView snapshot={snapshot} />), "kiosk-crosstable-group");
      expect(tags).toHaveLength(2);
      for (const tag of tags) expect(tag).not.toContain("aria-labelledby");
    }
  });

  it("no group: the empty state", () => {
    const html = renderToStaticMarkup(<KioskCrosstableView snapshot={{ ...INDIVIDUAL, groups: [] }} />);
    expect(html).toContain("kiosk.noStandingsYet");
  });
});
