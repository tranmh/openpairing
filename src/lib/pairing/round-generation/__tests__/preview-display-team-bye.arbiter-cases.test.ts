/**
 * The pairing preview's team points before the round count a team bye as the
 * generator's seating order does (`teamByeEngineScore`), not always as a won
 * match (decision record D3, question 3).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { buildPreviewDisplay } from "../preview-display";
import type { GenerationPlan } from "../plan";

const plan = { nextRoundNumber: 2, rounds: [] } as unknown as GenerationPlan;

beforeEach(() => {
  vi.mocked(db.player.findMany).mockResolvedValue([] as never);
  vi.mocked(db.team.findMany).mockResolvedValue([
    { id: "A", name: "A", shortName: null },
    { id: "B", name: "B", shortName: null },
    { id: "C", name: "C", shortName: null },
  ] as never);
  // Round 1: A had the bye, B and C drew 2–2.
  vi.mocked(db.round.findMany).mockResolvedValue([
    {
      pairings: [],
      teamPairings: [
        { homeTeamId: "A", awayTeamId: null, homeScore: 4, awayScore: 0 },
        { homeTeamId: "B", awayTeamId: "C", homeScore: 2, awayScore: 2 },
      ],
    },
  ] as never);
});

describe("buildPreviewDisplay — team points before the round", () => {
  it.each([
    [0, 0],
    [0.5, 0.5],
    [1, 1],
  ])("a bye worth %s counts %s for the team", async (byeScore, expected) => {
    const display = await buildPreviewDisplay("t1", plan, byeScore);
    expect(display.teamScoresBefore).toEqual({ A: expected, B: 0.5, C: 0.5 });
  });

  it("without a bye score (an individual regeneration preview): a bye counts 1", async () => {
    const display = await buildPreviewDisplay("t1", plan);
    expect(display.teamScoresBefore.A).toBe(1);
  });
});
