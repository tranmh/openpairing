/// <reference types="vitest/globals" />
// Printable FIDE rating report (RTG — docs/plans/fide-endorsement.md,
// Workstream C). Follows the report/dwz component-test pattern
// (rating-preview-cell.test.tsx): direct-call the component — next-intl is
// mocked in src/test/setup-intl.ts, so `useTranslations("reports")` yields
// `reports.<key>` — and walk the returned element tree for its text.
//
// The report data is built through the REAL builder
// (`buildFideRatingReport`), not hand-crafted rows, so the test also pins
// that the component renders the builder's actual output shape.

import { describe, it, expect } from "vitest";
import { FideRatingReportView } from "../fide-rating-report";
import { buildFideRatingReport } from "@/lib/export/fide-rating-report";
import type { GameResult } from "@/generated/prisma/client";

// Walk a returned React element tree and collect its text content in order.
// Function-component elements are invoked so their output is included.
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

const tournamentInfo = {
  name: "Test Open",
  type: "SWISS",
  dateFrom: new Date("2026-07-01"),
  dateTo: new Date("2026-07-05"),
  location: "Berlin",
};

// Players: A (2000, K=10) — one counted win, one game vs unrated, one
// forfeit win; B (2084, K default) — the counted loss + forfeit loss;
// C — FIDE-unrated (insufficient).
const players = [
  { id: "a", name: "Anna Aronjan", fideId: "1000001", federation: "GER", rating: 2000, kFactor: 10 },
  { id: "b", name: "Boris Botwinnik", fideId: "1000002", federation: "AUT", rating: 2084, kFactor: null },
  { id: "c", name: "Clara Carlsen", fideId: null, federation: null, rating: 0, kFactor: null },
];

const games = [
  { roundNumber: 1, whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN" as GameResult },
  { roundNumber: 2, whitePlayerId: "a", blackPlayerId: "c", result: "WHITE_WIN" as GameResult },
  { roundNumber: 3, whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN_FORFEIT" as GameResult },
  // A bye (no opponent) must never appear in the report.
  { roundNumber: 4, whitePlayerId: "a", blackPlayerId: null, result: "BYE" as GameResult },
];

const report = buildFideRatingReport(
  {
    name: tournamentInfo.name,
    federation: "GER",
    location: tournamentInfo.location,
    dateFrom: tournamentInfo.dateFrom,
    dateTo: tournamentInfo.dateTo,
    timeControl: "90+30",
    timeControlType: "STANDARD",
  },
  players,
  games,
);

const out = textOf(
  FideRatingReportView({ tournament: tournamentInfo, report }) as unknown,
);

describe("FideRatingReportView", () => {
  it("renders the report title and tournament header through i18n", () => {
    expect(out).toContain("reports.ratingReport");
    expect(out).toContain("Test Open");
  });

  it("shows the federation / rating-list / time-control meta line", () => {
    expect(out).toContain("reports.ratingReportFederation: GER");
    expect(out).toContain("reports.ratingReportRatingList: STANDARD");
    expect(out).toContain("reports.ratingReportTimeControl: 90+30");
  });

  it("per player: opponent rows with Rc and per-game W/We", () => {
    // A's counted game vs B: Rc 2084, W 1, We 0.38 (Table 8.1a, dp −84).
    expect(out).toContain("Boris Botwinnik");
    expect(out).toContain("2084");
    expect(out).toContain("0.38");
    // B's side of the same game: We 0.62.
    expect(out).toContain("0.62");
  });

  it("marks uncounted games (forfeit, unrated opponent) and never shows byes", () => {
    // Forfeit + unrated-opponent rows carry the dagger mark, counted rows ✓.
    expect(out).toContain("†");
    expect(out).toContain("✓");
    // A's round-4 bye is absent: no player block reaches round 4.
    for (const p of report.players) {
      expect(p.games.every((g) => g.roundNumber !== 4)).toBe(true);
    }
  });

  it("shows K and ΔR raw + rounded + new rating", () => {
    // A: K=10, ΔR raw +6.20 → +6 → 2006.
    expect(out).toMatch(/K:\s+10/);
    expect(out).toContain("+6.20");
    expect(out).toContain("+6");
    expect(out).toContain("2006");
    // B: default K=20, ΔR raw −12.40 → −12 → 2072.
    expect(out).toMatch(/K:\s+20/);
    expect(out).toContain("-12.40");
    expect(out).toContain("2072");
  });

  it("FIDE-unrated player gets the no-rated-games note instead of totals", () => {
    expect(out).toContain("Clara Carlsen");
    expect(out).toContain("reports.ratingReportNoRatedGames");
  });

  it("renders the footnotes", () => {
    expect(out).toContain("reports.ratingReportFootnoteUncounted");
    expect(out).toContain("reports.ratingReportFootnoteByes");
    expect(out).toContain("reports.ratingReportFootnoteRounding");
  });

  it("all labels go through t() — column headers are i18n keys, not English", () => {
    expect(out).toContain("reports.ratingReportColOpponent");
    expect(out).toContain("reports.ratingReportColRated");
    expect(out).not.toMatch(/>\s*Opponent\s*</);
  });

  it("empty tournament renders the empty state", () => {
    const empty = buildFideRatingReport(report.tournament, [], []);
    const emptyOut = textOf(
      FideRatingReportView({
        tournament: tournamentInfo,
        report: empty,
      }) as unknown,
    );
    expect(emptyOut).toContain("reports.ratingReportNoPlayers");
  });
});
