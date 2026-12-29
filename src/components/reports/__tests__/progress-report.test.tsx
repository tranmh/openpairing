/// <reference types="vitest/globals" />
// Progress table (Fortschrittstabelle) report component. Direct-call pattern
// (see fide-rating-report.test.tsx): next-intl is mocked in
// src/test/setup-intl.ts, so `t("key")` yields `reports.<key>`.

import { describe, it, expect } from "vitest";
import { ProgressReport } from "../progress-report";
import { buildProgressTable, buildTeamProgressTable } from "@/lib/reports/progress";

function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") {
    return textOf((el.type as (p: unknown) => unknown)(el.props ?? {}));
  }
  return textOf((el.props as { children?: unknown } | undefined)?.children);
}

/** The `className` of the row header (`<th scope="row">`) whose text is `name`. */
function rowHeaderClass(node: unknown, name: string): string | undefined {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = rowHeaderClass(n, name);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (typeof el.type === "function") return rowHeaderClass((el.type as (p: unknown) => unknown)(el.props ?? {}), name);
  if (el.type === "th" && el.props?.scope === "row" && textOf(el.props?.children).trim() === name) {
    return String(el.props?.className ?? "");
  }
  return rowHeaderClass(el.props?.children, name);
}

const tournament = {
  name: "Test Open",
  type: "SWISS",
  dateFrom: new Date("2026-07-01"),
  dateTo: new Date("2026-07-05"),
  location: "Berlin",
};

describe("ProgressReport", () => {
  it("renders positions, cells with localized colour letters and running scores", () => {
    const table = buildProgressTable(
      [
        { playerId: "a", name: "Anna", rank: 1, score: 1.5 },
        { playerId: "b", name: "Ben", rank: 2, score: 0.5 },
      ],
      [
        { roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] },
        { roundNumber: 2, pairings: [{ whitePlayerId: "b", blackPlayerId: "a", result: "DRAW" }] },
      ],
    );
    const text = textOf(
      ProgressReport({ tournament, table, teamTable: null, isTeam: false }),
    );
    expect(text).toContain("reports.progressTable");
    expect(text).toContain("Anna");
    expect(text).toContain("2reports.progressColorWhite1");
    expect(text).toContain("2reports.progressColorBlack½");
    expect(text).toContain("1½");
    expect(text).toContain("reports.progressLegend");
  });

  it("shows the empty state before any round is completed", () => {
    const table = buildProgressTable([{ playerId: "a", name: "Anna", rank: 1, score: 0 }], []);
    const text = textOf(ProgressReport({ tournament, table, teamTable: null, isTeam: false }));
    expect(text).toContain("reports.progressEmpty");
  });

  it("mutes a withdrawn row's name in both variants (the team row like the player row)", () => {
    const table = buildProgressTable(
      [
        { playerId: "a", name: "Anna", rank: 1, score: 1 },
        { playerId: "b", name: "Ben", rank: 2, score: 0, withdrawn: true },
      ],
      [{ roundNumber: 1, pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" }] }],
    );
    const individual = ProgressReport({ tournament, table, teamTable: null, isTeam: false });
    expect(rowHeaderClass(individual, "Ben")).toContain("text-muted-foreground");
    expect(rowHeaderClass(individual, "Anna")).not.toContain("text-muted-foreground");

    const teamTable = buildTeamProgressTable(
      [
        { teamId: "x", name: "Team X", rank: 1, matchPoints: 2, gamePoints: 2.5 },
        { teamId: "y", name: "Team Y", rank: 2, matchPoints: 0, gamePoints: 1.5, withdrawn: true },
      ],
      [{ roundNumber: 1, teamPairings: [{ homeTeamId: "x", awayTeamId: "y", homeScore: 2.5, awayScore: 1.5, boardPairings: [] }] }],
      { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2, pointsForBye: 0.5, boardCount: 4 },
    );
    const team = ProgressReport({ tournament: { ...tournament, type: "SWISS_TEAM" }, table: null, teamTable, isTeam: true });
    expect(rowHeaderClass(team, "Team Y")).toContain("text-muted-foreground");
    expect(rowHeaderClass(team, "Team X")).not.toContain("text-muted-foreground");
  });

  it("renders the team variant with match + game point totals", () => {
    const teamTable = buildTeamProgressTable(
      [
        { teamId: "x", name: "Team X", rank: 1, matchPoints: 2, gamePoints: 2.5 },
        { teamId: "y", name: "Team Y", rank: 2, matchPoints: 0, gamePoints: 1.5 },
      ],
      [{ roundNumber: 1, teamPairings: [{ homeTeamId: "x", awayTeamId: "y", homeScore: 2.5, awayScore: 1.5, boardPairings: [] }] }],
      { pairingsAccordingTo: "MATCH_POINTS_2_1_0", matchPointsForBye: 2, pointsForBye: 0.5, boardCount: 4 },
    );
    const text = textOf(
      ProgressReport({ tournament: { ...tournament, type: "SWISS_TEAM" }, table: null, teamTable, isTeam: true }),
    );
    expect(text).toContain("Team X");
    expect(text).toContain("2 2½");
    expect(text).toContain("reports.progressColMatchPoints");
    expect(text).toContain("reports.progressTeamLegend");
  });
});
