import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { digestRow } from "@/test/dom-pin";
import { KioskStandingsView } from "../standings-view";
import { KioskCrosstableView } from "../crosstable-view";
import type { KioskCrosstableSnapshot, KioskStandingsSnapshot } from "@/lib/kiosk/snapshots";

/**
 * Byte-level DOM pin of the kiosk standings and crosstable views for every
 * UNGROUPED snapshot shape (individual, team, WAM groups, empty, a pipeline
 * stage with its Endstand). Written before the grouped-stage shape was added
 * (docs/plans/open-issues-after-refactoring.md A12): a stage without
 * `StageGroup`s must keep rendering exactly this markup.
 */

const BASE = {
  tournamentName: "Kiosk Open",
  tournamentType: "SWISS" as const,
  ratedFide: true,
  fideRatingType: "FIDE_STANDARD",
  updatedAt: "2026-03-15T12:00:00.000Z",
};

const IND_ROWS = [
  { rank: 1, playerId: "p1", name: "Anna", rating: 2100, score: 2.5, tiebreaks: [{ type: "BUCHHOLZ", value: 4.5 }], withdrawn: false },
  { rank: 2, playerId: "p2", name: "Bert", rating: 1990, score: 2, tiebreaks: [{ type: "BUCHHOLZ", value: 4 }], withdrawn: false },
  { rank: 3, playerId: "p3", name: "Cleo", rating: 1800, score: 1.5, tiebreaks: [{ type: "BUCHHOLZ", value: 3.25 }], withdrawn: false },
  { rank: 4, playerId: "p4", name: "Dora", rating: 1700, score: 0, tiebreaks: [{ type: "BUCHHOLZ", value: 2 }], withdrawn: true },
];

const TEAM_ROWS = [
  { rank: 1, teamId: "t1", name: "Rooks", shortName: null, averageRating: 2000, matchPoints: 4, gamePoints: 5.5, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 7 }] },
  { rank: 2, teamId: "t2", name: "Knights", shortName: "KN", averageRating: 1900, matchPoints: 2, gamePoints: 4, tiebreaks: [{ type: "SONNEBORN_BERGER", value: 3.5 }] },
];

const TB = [{ type: "BUCHHOLZ", abbreviation: "BH" }];

const STANDINGS: Record<string, KioskStandingsSnapshot> = {
  individual: {
    ...BASE,
    variant: "individual",
    round: 3,
    totalRounds: 5,
    rows: IND_ROWS,
    tiebreakColumns: TB,
  },
  "individual, tiebreaks dropped": {
    ...BASE,
    variant: "individual",
    round: 3,
    totalRounds: 5,
    rows: IND_ROWS,
    tiebreakColumns: TB,
    tiebreaksDroppedUnrated: true,
  },
  "individual, empty": {
    ...BASE,
    variant: "individual",
    round: null,
    totalRounds: 5,
    rows: [],
    tiebreakColumns: [],
  },
  "individual, pipeline stage with Endstand": {
    ...BASE,
    variant: "individual",
    round: 4,
    totalRounds: 5,
    rows: IND_ROWS.slice(0, 2),
    tiebreakColumns: TB,
    stages: [
      { id: "s0", index: 0, name: "Vorrunde", system: "SWISS", status: "COMPLETED", isPlayoff: false },
      { id: "s1", index: 1, name: "Finale", system: "ROUND_ROBIN", status: "COMPLETED", isPlayoff: false },
    ],
    activeStageId: "s1",
    stageId: "s1",
    stageName: "Finale",
    finalRanking: [
      { rank: 1, entrantId: "p1", name: "Anna", exitStageName: "Finale" },
      { rank: 2, entrantId: "p2", name: "Bert", exitStageName: "Finale" },
      { rank: 3, entrantId: "p3", name: "Cleo", exitStageName: "Vorrunde" },
    ],
  },
  "individual, empty with Endstand": {
    ...BASE,
    variant: "individual",
    round: null,
    totalRounds: 5,
    rows: [],
    tiebreakColumns: [],
    stageName: "Finale",
    finalRanking: [{ rank: 1, entrantId: "p1", name: "Anna", exitStageName: "Finale" }],
  },
  team: {
    ...BASE,
    tournamentType: "SWISS_TEAM",
    variant: "team",
    round: 2,
    totalRounds: 5,
    rows: TEAM_ROWS,
    tiebreakColumns: [{ type: "SONNEBORN_BERGER", abbreviation: "SB" }],
    stageName: "Vorrunde",
  },
  "team, empty": {
    ...BASE,
    tournamentType: "SWISS_TEAM",
    variant: "team",
    round: null,
    totalRounds: 5,
    rows: [],
    tiebreakColumns: [],
  },
  wam: {
    ...BASE,
    tournamentType: "WAM",
    variant: "wam",
    groups: [
      { groupName: "A", completedRounds: 2, totalRounds: 3, rows: IND_ROWS.slice(0, 2), tiebreakColumns: TB },
      { groupName: "B", completedRounds: 1, totalRounds: 3, rows: IND_ROWS.slice(2), tiebreakColumns: TB, tiebreaksDroppedUnrated: true },
    ],
  },
  "wam, empty": {
    ...BASE,
    tournamentType: "WAM",
    variant: "wam",
    groups: [],
  },
};

const CROSS_ROWS = [
  { playerId: "p1", name: "Anna", rating: 2100, rank: 1, score: 1.5, cells: [null, { results: [{ score: "1", roundNumber: 1 }] }, { results: [{ score: "½", roundNumber: 2 }] }] },
  { playerId: "p2", name: "Bert", rating: 1990, rank: 2, score: 1, cells: [{ results: [{ score: "0", roundNumber: 1 }] }, null, { results: [] }] },
  { playerId: "p3", name: "Cleo", rating: 1800, rank: 3, score: 0.5, cells: [{ results: [{ score: "½", roundNumber: 2 }] }, { results: [] }, null] },
];

const TEAM_CROSS_ROWS = [
  { teamId: "t1", name: "Rooks", rank: 1, matchPoints: 2, gamePoints: 3, cells: [null, { results: [{ homeScore: 3, awayScore: 1, roundNumber: 1 }] }] },
  { teamId: "t2", name: "Knights", rank: 2, matchPoints: 0, gamePoints: 1, cells: [{ results: [{ homeScore: 1, awayScore: 3, roundNumber: 1 }] }, null] },
];

const CROSSTABLES: Record<string, KioskCrosstableSnapshot> = {
  individual: { ...BASE, variant: "individual", round: 2, rows: CROSS_ROWS },
  "individual, empty": { ...BASE, variant: "individual", round: null, rows: [] },
  team: { ...BASE, tournamentType: "RR_TEAM", variant: "team", round: 1, rows: TEAM_CROSS_ROWS },
  "team, empty": { ...BASE, tournamentType: "RR_TEAM", variant: "team", round: null, rows: [] },
};

describe("kiosk standings view: ungrouped snapshots (DOM pin)", () => {
  it("renders every ungrouped shape byte for byte as pinned", () => {
    const rows = Object.entries(STANDINGS).map(([label, snapshot]) =>
      digestRow(label, renderToStaticMarkup(<KioskStandingsView snapshot={snapshot} />)),
    );
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it("individual: full markup", () => {
    expect(renderToStaticMarkup(<KioskStandingsView snapshot={STANDINGS.individual} />)).toMatchSnapshot();
  });
});

describe("kiosk crosstable view: ungrouped snapshots (DOM pin)", () => {
  it("renders every ungrouped shape byte for byte as pinned", () => {
    const rows = Object.entries(CROSSTABLES).map(([label, snapshot]) =>
      digestRow(label, renderToStaticMarkup(<KioskCrosstableView snapshot={snapshot} />)),
    );
    expect(rows.join("\n")).toMatchSnapshot();
  });

  it("individual: full markup", () => {
    expect(renderToStaticMarkup(<KioskCrosstableView snapshot={CROSSTABLES.individual} />)).toMatchSnapshot();
  });
});
