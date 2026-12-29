/**
 * The strike rule (SVW WTO § 8 (2), `loadStruckTeamIds`) in a league round
 * robin with rounds still open (Phase 3 review finding 3): a match the table
 * counts — every match of a completed round, a decided match of an open round
 * — shows whether the withdrawn team came. A forfeit-only match of an open
 * round shows nothing yet (finding 1).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    team: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { loadStruckTeamIds } from "../struck-teams";

const mocked = vi.mocked(db, { partial: true, deep: true });
const board = (result: string, blackPlayerId: string | null = "b") => ({ result, blackPlayerId, whiteIsHome: true });
const match = (roundNumber: number, status: string, home: string, away: string, boards: ReturnType<typeof board>[]) => ({
  homeTeamId: home,
  awayTeamId: away,
  homeScore: 1,
  awayScore: 0,
  round: { status, roundNumber, stage: null },
  boardPairings: boards,
});

beforeEach(() => {
  vi.clearAllMocks();
  // 6 teams, single round robin: W plans 5 matches; threshold 50 %.
  mocked.team.findMany.mockResolvedValue(
    ["W", "A", "B", "C", "D", "E"].map((id) => ({ id, active: id !== "W" })) as never,
  );
});

function tournament(kind: string | null) {
  mocked.tournament.findUnique.mockResolvedValue({
    type: "RR_TEAM",
    rounds: 5,
    replays: 1,
    leagueStrikeWithdrawnPercent: 50,
    event: kind ? { kind } : null,
  } as never);
}

describe("loadStruckTeamIds with rounds still open", () => {
  // W came to 3 of 5: rounds 1 and 2 completed, round 3 under way (a postponed
  // match elsewhere keeps it open) — W's round-3 match was played.
  const matches = [
    match(1, "COMPLETED", "W", "A", [board("WHITE_WIN")]),
    match(2, "COMPLETED", "B", "W", [board("DRAW")]),
    match(3, "IN_PROGRESS", "W", "C", [board("BLACK_WIN")]),
    match(4, "PAIRED", "D", "W", [board("NOT_PLAYED")]),
    match(5, "PAIRED", "W", "E", [board("NOT_PLAYED")]),
  ];

  it("a league round robin counts the decided match of the open round: 3 of 5 — not struck", async () => {
    tournament("LEAGUE_SEASON");
    mocked.teamPairing.findMany.mockResolvedValue(matches as never);
    expect(await loadStruckTeamIds("t1")).toEqual(new Set());
  });

  it("outside a league season only completed rounds show an appearance: 2 of 5 — struck", async () => {
    tournament(null);
    mocked.teamPairing.findMany.mockResolvedValue(matches as never);
    expect(await loadStruckTeamIds("t1")).toEqual(new Set(["W"]));
  });

  it("a forfeit-only match of an open round is no appearance (review finding 1)", async () => {
    tournament("LEAGUE_SEASON");
    const forfeit = [...matches.slice(0, 2), match(3, "IN_PROGRESS", "W", "C", [board("WHITE_WIN_FORFEIT", null)]), ...matches.slice(3)];
    mocked.teamPairing.findMany.mockResolvedValue(forfeit as never);
    expect(await loadStruckTeamIds("t1")).toEqual(new Set(["W"]));
  });
});

describe("loadStruckTeamIds under the public view (final review)", () => {
  // W's round-3 match is a captain entry awaiting approval in a division that
  // does not release results before approval: the public table does not count
  // it, so it does not show the public that W came.
  const held = [
    match(1, "COMPLETED", "W", "A", [board("WHITE_WIN")]),
    match(2, "COMPLETED", "B", "W", [board("DRAW")]),
    { ...match(3, "IN_PROGRESS", "W", "C", [board("BLACK_WIN")]), reportStatus: "ENTERED" },
    match(4, "PAIRED", "D", "W", [board("NOT_PLAYED")]),
    match(5, "PAIRED", "W", "E", [board("NOT_PLAYED")]),
  ];

  function heldDivision(release: boolean) {
    mocked.tournament.findUnique.mockResolvedValue({
      type: "RR_TEAM",
      rounds: 5,
      replays: 1,
      leagueStrikeWithdrawnPercent: 50,
      leagueReleaseResults: release,
      event: { kind: "LEAGUE_SEASON" },
    } as never);
    mocked.teamPairing.findMany.mockResolvedValue(held as never);
  }

  it("the director's table counts the entry (3 of 5); the public table holds it back (2 of 5: struck)", async () => {
    heldDivision(false);
    expect(await loadStruckTeamIds("t1")).toEqual(new Set());
    expect(await loadStruckTeamIds("t1", { publicView: true })).toEqual(new Set(["W"]));
  });

  it("a division that releases results: the same set for both views", async () => {
    heldDivision(true);
    expect(await loadStruckTeamIds("t1", { publicView: true })).toEqual(new Set());
  });
});
