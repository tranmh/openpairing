/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * Phase 3 (docs/plans/arbiter-flexibility.md): "convert to knockout" mid-event
 * appends a KNOCKOUT(_TEAM) stage and keeps `tournament.type` (stage 0's system),
 * as every Swiss → KO pipeline does. The chrome's tab row must still offer the
 * bracket — next to the crosstable of the score stage.
 */

const mockStageCount = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournamentImage: { findFirst: async () => null, count: async () => 0 },
    hallPlan: { findUnique: async () => null },
    stage: { count: (...a: unknown[]) => mockStageCount(...a) },
  },
}));
vi.mock("@/lib/images/service", () => ({ imageFilePath: () => "/img" }));

import { PublicTournamentChrome } from "../public-tournament-chrome";

const BASE = "/public/tournaments/open";

const tournament = {
  id: "t1",
  name: "Open",
  type: "SWISS" as const,
  status: "IN_PROGRESS",
  location: null,
  dateFrom: null,
  dateTo: null,
  rounds: 6,
  timeControl: null,
  timeControlType: "STANDARD",
  registrationOpen: false,
  federation: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
};

function tabHrefs(node: unknown, out: string[] = []): string[] {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => tabHrefs(n, out));
    return out;
  }
  const el = node as ReactElement<{ children?: unknown; role?: string; href?: string }>;
  if (el.props?.role === "tab" && el.props.href) out.push(el.props.href);
  tabHrefs(el.props?.children, out);
  return out;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("chrome tabs of a tournament with a knockout stage", () => {
  it("a Swiss converted to knockout shows the crosstable and the bracket", async () => {
    mockStageCount.mockResolvedValue(1);
    const hrefs = tabHrefs(
      await PublicTournamentChrome({ basePath: BASE, activeTab: "standings", tournament }),
    );
    expect(hrefs).toContain(`${BASE}/crosstable`);
    expect(hrefs).toContain(`${BASE}/bracket`);
  });

  it("a classic Swiss shows no bracket", async () => {
    mockStageCount.mockResolvedValue(0);
    const hrefs = tabHrefs(
      await PublicTournamentChrome({ basePath: BASE, activeTab: "standings", tournament }),
    );
    expect(hrefs).toContain(`${BASE}/crosstable`);
    expect(hrefs).not.toContain(`${BASE}/bracket`);
  });

  it("a classic knockout keeps the bracket only", async () => {
    const hrefs = tabHrefs(
      await PublicTournamentChrome({
        basePath: BASE,
        activeTab: "bracket",
        tournament: { ...tournament, type: "KNOCKOUT" as const },
      }),
    );
    expect(hrefs).toContain(`${BASE}/bracket`);
    expect(hrefs).not.toContain(`${BASE}/crosstable`);
  });
});
