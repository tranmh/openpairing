/**
 * The round-robin generation plan as the arbiter presses "pair": the whole
 * Berger schedule mapped onto the real players (seed order by starting rank,
 * rating or lot), the bye rows of an odd field, Scheveningen groups,
 * the simultaneous exhibition, and the manual mode (an empty round, or the
 * "not yet met" pre-fill after a mid-event conversion). Reads are mocked;
 * nothing is written by a plan.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));

vi.mock("../block-answer", () => ({
  refusalAnswer: vi.fn((_ctx: unknown, key: string, params?: Record<string, unknown>) => ({ refusal: key, params })),
  blockAnswer: vi.fn(),
}));

vi.mock("@/lib/shuffle", () => ({
  // The lot, made deterministic: reverse the field.
  shuffleInPlace: vi.fn(<T,>(items: T[]) => items.reverse()),
}));

const roundFindMany = vi.fn();
const playerFindMany = vi.fn();
const teamFindMany = vi.fn();
const excludedFindMany = vi.fn(async (..._a: unknown[]) => [] as unknown[]);
vi.mock("@/lib/db", () => ({
  db: {
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    team: { findMany: (...a: unknown[]) => teamFindMany(...a) },
    excludedRound: { findMany: (...a: unknown[]) => excludedFindMany(...a) },
  },
}));

import { planRoundRobinRounds } from "../round-robin";
import { notYetMetIndividualRound, notYetMetTeamRound } from "../not-yet-met-round";
import type { RoundGenerationContext } from "../context";
import type { GenerationPlan, PlannedRound } from "../plan";

interface P {
  id: string;
  startingRank: number;
  ratingNational: number;
  ratingInternational: number;
  group: string | null;
}

const player = (n: number, rating = 0, group: string | null = null): P => ({
  id: `p${n}`,
  startingRank: n,
  ratingNational: rating,
  ratingInternational: 0,
  group,
});

function ctx(over: {
  rrMode?: string;
  replays?: number | null;
  rrSortOrder?: string;
  rrHostPlayerId?: string | null;
  nextRoundNumber?: number;
} = {}): RoundGenerationContext {
  return {
    id: "t1",
    tournament: {
      id: "t1",
      sortingDisplay: "NATIONAL_RATING",
      replays: over.replays === undefined ? 1 : over.replays,
      rrSortOrder: over.rrSortOrder ?? "rank",
      rrHostPlayerId: over.rrHostPlayerId ?? null,
    },
    activeStage: { id: "s0", pairingSystem: "ROUND_ROBIN", config: {} },
    rrMode: over.rrMode ?? "standard",
    stageGroups: [],
    nextRoundNumber: over.nextRoundNumber ?? 1,
    byeResult: "BYE_FULL",
    t: { tStages: (k: string) => k },
  } as unknown as RoundGenerationContext;
}

async function plan(c: RoundGenerationContext): Promise<GenerationPlan> {
  const r = await planRoundRobinRounds(c);
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.response)}`);
  return r.plan;
}

async function refusal(c: RoundGenerationContext): Promise<unknown> {
  const r = await planRoundRobinRounds(c);
  expect(r.ok).toBe(false);
  return (r as { response: unknown }).response;
}

const rows = (round: PlannedRound) =>
  round.pairings.map((p) => `${p.boardNumber}:${p.whitePlayerId}-${p.blackPlayerId ?? "bye"}:${p.result}`);

beforeEach(() => {
  roundFindMany.mockReset();
  playerFindMany.mockReset();
  teamFindMany.mockReset();
  roundFindMany.mockResolvedValue([]);
});

describe("standard round robin: the Berger schedule on the real field", () => {
  it("4 players in starting order: round 1 is p1-p4, p2-p3; three rounds; the schedule length is reported", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3, 4].map((n) => player(n)));
    const p = await plan(ctx());
    expect(p.variant).toBe("standard");
    expect(p.data.totalRounds).toBe(3);
    expect(p.rounds.map(rows)).toEqual([
      ["1:p1-p4:NOT_PLAYED", "2:p2-p3:NOT_PLAYED"],
      ["1:p4-p3:NOT_PLAYED", "2:p1-p2:NOT_PLAYED"],
      ["1:p2-p4:NOT_PLAYED", "2:p3-p1:NOT_PLAYED"],
    ]);
  });

  it("5 players: one bye row per round with the bye result, everybody's bye once, games not played yet", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3, 4, 5].map((n) => player(n)));
    const p = await plan(ctx());
    expect(p.rounds).toHaveLength(5);
    expect(rows(p.rounds[0])).toEqual(["1:p1-bye:BYE_FULL", "2:p2-p5:NOT_PLAYED", "3:p3-p4:NOT_PLAYED"]);
    const byes = p.rounds.map((r) => r.pairings.filter((x) => x.blackPlayerId === null).map((x) => x.whitePlayerId));
    expect(byes).toEqual([["p1"], ["p4"], ["p2"], ["p5"], ["p3"]]);
  });

  it("rrSortOrder rating: the strongest is position 1; equal ratings keep the starting order", async () => {
    playerFindMany.mockResolvedValue([player(1, 1500), player(2, 2100), player(3, 1800), player(4, 1800)]);
    const p = await plan(ctx({ rrSortOrder: "rating" }));
    // Positions: 1 = p2 (2100), 2 = p3 (1800, rank 3), 3 = p4 (1800, rank 4), 4 = p1.
    expect(rows(p.rounds[0])).toEqual(["1:p2-p1:NOT_PLAYED", "2:p3-p4:NOT_PLAYED"]);
  });

  it("rrSortOrder random: the drawn order is the seed order", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3, 4].map((n) => player(n)));
    const p = await plan(ctx({ rrSortOrder: "random" }));
    // Lot (mocked) = p4, p3, p2, p1.
    expect(rows(p.rounds[0])).toEqual(["1:p4-p1:NOT_PLAYED", "2:p3-p2:NOT_PLAYED"]);
  });

  it("double round robin of 4: 6 rounds, cycle 1 ends with the last two Berger rounds swapped, cycle 2 mirrored", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3, 4].map((n) => player(n)));
    const p = await plan(ctx({ replays: 2 }));
    expect(p.data.totalRounds).toBe(6);
    expect(p.rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows(p.rounds[1])).toEqual(["1:p2-p4:NOT_PLAYED", "2:p3-p1:NOT_PLAYED"]);
    expect(rows(p.rounds[3])).toEqual(["1:p4-p1:NOT_PLAYED", "2:p3-p2:NOT_PLAYED"]);
  });

  it("replays not set: one cycle", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3].map((n) => player(n)));
    const p = await plan(ctx({ replays: null }));
    expect(p.rounds).toHaveLength(3);
  });

  it.each([0, 1, 2])("%i active players: refused, a round robin needs three", async (n) => {
    playerFindMany.mockResolvedValue(Array.from({ length: n }, (_, i) => player(i + 1)));
    expect(await refusal(ctx())).toEqual({ refusal: "minThreePlayersForRoundRobin", params: undefined });
  });

  it("only active players are read, in starting order", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3].map((n) => player(n)));
    await plan(ctx());
    expect(playerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1", active: true }, orderBy: { startingRank: "asc" } }),
    );
  });

  it("12 players: every round seats every player once on boards 1..6", async () => {
    playerFindMany.mockResolvedValue(Array.from({ length: 12 }, (_, i) => player(i + 1)));
    const p = await plan(ctx());
    expect(p.rounds).toHaveLength(11);
    for (const r of p.rounds) {
      expect(r.pairings.map((x) => x.boardNumber)).toEqual([1, 2, 3, 4, 5, 6]);
      const seated = r.pairings.flatMap((x) => [x.whitePlayerId, x.blackPlayerId]);
      expect(new Set(seated).size).toBe(12);
    }
  });
});

describe("Scheveningen: group A against group B", () => {
  it("2 against 2: A White in round 1, B White in round 2, nobody meets their own group", async () => {
    playerFindMany.mockResolvedValue([player(1, 0, "A"), player(2, 0, "B"), player(3, 0, "A"), player(4, 0, "B")]);
    const p = await plan(ctx({ rrMode: "scheveningen" }));
    expect(p.variant).toBe("scheveningen");
    expect(p.data.totalRounds).toBe(2);
    expect(p.rounds.map(rows)).toEqual([
      ["1:p1-p2:NOT_PLAYED", "2:p3-p4:NOT_PLAYED"],
      ["1:p4-p1:NOT_PLAYED", "2:p2-p3:NOT_PLAYED"],
    ]);
  });

  it("2 against 3: three rounds of two games, the B player sitting out gets no row", async () => {
    playerFindMany.mockResolvedValue([
      player(1, 0, "A"),
      player(2, 0, "A"),
      player(3, 0, "B"),
      player(4, 0, "B"),
      player(5, 0, "B"),
    ]);
    const p = await plan(ctx({ rrMode: "scheveningen" }));
    expect(p.rounds).toHaveLength(3);
    for (const r of p.rounds) {
      expect(r.pairings).toHaveLength(2);
      expect(r.pairings.every((x) => x.blackPlayerId !== null && x.result === "NOT_PLAYED")).toBe(true);
    }
  });

  it.each([
    ["no group A", ["B", "B", "B"]],
    ["no group B", ["A", "A"]],
    ["nobody grouped yet", [null, null, null, null]],
  ] as [string, (string | null)[]][])("%s: refused, players must be in groups A and B", async (_n, groups) => {
    playerFindMany.mockResolvedValue(groups.map((g, i) => player(i + 1, 0, g)));
    expect(await refusal(ctx({ rrMode: "scheveningen" }))).toEqual({ refusal: "playersInGroupsRequired", params: undefined });
  });

  it("two players without a group (one lower-case 'a'): refused with their count", async () => {
    playerFindMany.mockResolvedValue([player(1, 0, "A"), player(2, 0, "B"), player(3, 0, null), player(4, 0, "a")]);
    expect(await refusal(ctx({ rrMode: "scheveningen" }))).toEqual({ refusal: "playersWithoutGroup", params: { count: 2 } });
  });

  it("double Scheveningen 3 against 3: six rounds, every A-B pair once with each colour", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3, 4, 5, 6].map((n) => player(n, 0, n <= 3 ? "A" : "B")));
    const p = await plan(ctx({ rrMode: "scheveningen", replays: 2 }));
    expect(p.rounds).toHaveLength(6);
    const games = p.rounds.flatMap((r) => r.pairings.map((x) => `${x.whitePlayerId}-${x.blackPlayerId}`));
    for (const a of ["p1", "p2", "p3"]) {
      for (const b of ["p4", "p5", "p6"]) {
        expect(games.filter((g) => g === `${a}-${b}`)).toHaveLength(1);
        expect(games.filter((g) => g === `${b}-${a}`)).toHaveLength(1);
      }
    }
  });
});

describe("simultaneous exhibition", () => {
  it("host + 3: one round, the host White on boards 1..3", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3, 4].map((n) => player(n)));
    const p = await plan(ctx({ rrMode: "simultaneous", rrHostPlayerId: "p3" }));
    expect(p.rounds.map(rows)).toEqual([["1:p3-p1:NOT_PLAYED", "2:p3-p2:NOT_PLAYED", "3:p3-p4:NOT_PLAYED"]]);
  });

  it("two cycles: the host has Black in round 2", async () => {
    playerFindMany.mockResolvedValue([1, 2].map((n) => player(n)));
    const p = await plan(ctx({ rrMode: "simultaneous", rrHostPlayerId: "p1", replays: 2 }));
    expect(p.rounds.map(rows)).toEqual([["1:p1-p2:NOT_PLAYED"], ["1:p2-p1:NOT_PLAYED"]]);
  });

  it("no host chosen: refused", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3].map((n) => player(n)));
    expect(await refusal(ctx({ rrMode: "simultaneous" }))).toEqual({ refusal: "hostPlayerRequired", params: undefined });
  });

  it("the host withdrew (not among the active players): refused", async () => {
    playerFindMany.mockResolvedValue([1, 2, 3].map((n) => player(n)));
    expect(await refusal(ctx({ rrMode: "simultaneous", rrHostPlayerId: "p9" }))).toEqual({
      refusal: "hostPlayerNotInTournament",
      params: undefined,
    });
  });

  it("only the host is left: refused, nobody to play", async () => {
    playerFindMany.mockResolvedValue([player(1)]);
    expect(await refusal(ctx({ rrMode: "simultaneous", rrHostPlayerId: "p1" }))).toEqual({
      refusal: "minTwoActivePlayersRequired",
      params: undefined,
    });
  });
});

describe("manual round robin", () => {
  it("never converted: one empty round with the next round number", async () => {
    roundFindMany.mockResolvedValue([
      { roundNumber: 1, pairingSystem: "ROUND_ROBIN", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WINS" }] },
    ]);
    const p = await plan(ctx({ rrMode: "manual", nextRoundNumber: 2 }));
    expect(p.variant).toBe("manual");
    expect(p.rounds).toEqual([{ roundNumber: 2, fields: {}, pairings: [], teamMatches: [] }]);
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  it("converted from a Swiss after round 1: the pre-filled round pairs who have not met, the odd one out gets the bye row", async () => {
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WINS" },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE_FULL" },
        ],
      },
    ]);
    playerFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }, { id: "p3" }]);
    const p = await plan(ctx({ rrMode: "manual", nextRoundNumber: 2 }));
    expect(p.variant).toBe("manual-prefill");
    // p3 already had a bye; p2 has fewer byes than p3 and sits out (p1-p2 met).
    expect(p.rounds[0].roundNumber).toBe(2);
    expect(p.rounds[0].pairings).toEqual([
      { boardNumber: 1, whitePlayerId: "p3", blackPlayerId: "p1", result: "NOT_PLAYED", isManual: false },
      { boardNumber: 2, whitePlayerId: "p2", blackPlayerId: null, result: "BYE_FULL", isManual: false },
    ]);
  });
});

describe("notYetMetIndividualRound: the history of a converted round robin", () => {
  it.each([
    ["no round yet", []],
    ["only round-robin rounds", [{ roundNumber: 1, pairingSystem: "ROUND_ROBIN", pairings: [] }]],
    ["rounds without a recorded system", [{ roundNumber: 1, pairingSystem: null, pairings: [] }]],
  ] as [string, unknown[]][])("%s: not converted, no pre-fill", async (_n, rounds) => {
    roundFindMany.mockResolvedValue(rounds);
    expect(await notYetMetIndividualRound(ctx({ rrMode: "manual" }))).toBeNull();
  });

  it("only rounds that are not PENDING placeholders count", async () => {
    roundFindMany.mockResolvedValue([]);
    await notYetMetIndividualRound(ctx({ rrMode: "manual" }));
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1", status: { not: "PENDING" } }, orderBy: { roundNumber: "asc" } }),
    );
  });

  it("a withdrawn player's games are dropped and the remaining four pair without a rematch", async () => {
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" },
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "DRAW" },
          { whitePlayerId: "p5", blackPlayerId: null, result: "BYE_FULL" },
        ],
      },
      {
        roundNumber: 2,
        pairingSystem: "SWISS",
        pairings: [
          { whitePlayerId: "p4", blackPlayerId: "p1", result: "DRAW" },
          { whitePlayerId: "p3", blackPlayerId: "p5", result: "DRAW" },
          { whitePlayerId: "p2", blackPlayerId: null, result: "BYE_FULL" },
        ],
      },
    ]);
    // p5 withdrew after round 2.
    playerFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }]);
    const r = await notYetMetIndividualRound(ctx({ rrMode: "manual" }));
    // Open among the four: p1-p2, p2-p3, p3-p4; only {p1-p2, p3-p4} seats everybody.
    // Colours: p1 W, B (balance 0) vs p2 W + bye (balance +1) → p1 White;
    // p3 B, W and p4 B, W: both prefer Black, the same history → the
    // higher-placed p3 gets its preference (FIDE C.04.3 E.4): p4 White.
    expect(r).toEqual({
      pairs: [
        { white: "p1", black: "p2" },
        { white: "p4", black: "p3" },
      ],
      byes: [],
    });
  });

  it("a forfeited game still counts as met (the round robin does not replay it)", async () => {
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_FORFEIT_WIN" },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "DOUBLE_FORFEIT" },
        ],
      },
    ]);
    playerFindMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }, { id: "p3" }, { id: "p4" }]);
    const r = await notYetMetIndividualRound(ctx({ rrMode: "manual" }));
    const pairs = r!.pairs.map((p) => [p.white, p.black].sort().join("-"));
    expect(pairs).not.toContain("p1-p2");
    expect(pairs).not.toContain("p3-p4");
    expect(r!.pairs).toHaveLength(2);
  });
});

describe("notYetMetTeamRound: team round robin after a Swiss team conversion", () => {
  it("withdrawn teams are left out, a team bye is not a meeting, lineups come in board order", async () => {
    roundFindMany.mockResolvedValue([
      {
        roundNumber: 1,
        pairingSystem: "SWISS_TEAM",
        teamPairings: [
          { homeTeamId: "t1", awayTeamId: "t2" },
          { homeTeamId: "t3", awayTeamId: null },
        ],
      },
    ]);
    teamFindMany.mockResolvedValue([
      { id: "t1", active: true, members: [{ playerId: "a1", boardNumber: 1, player: { id: "a1", active: true } }] },
      { id: "t2", active: true, members: [] },
      { id: "t3", active: true, members: [{ playerId: "c1", boardNumber: 1, player: { id: "c1", active: false } }] },
      { id: "t4", active: false, members: [] },
    ]);
    const r = await notYetMetTeamRound(ctx({ rrMode: "manual" }));
    expect(r).not.toBeNull();
    // t1-t2 met, t3 had the bye: the bye goes to the lowest-placed team without one
    // whose rest can meet (t2); t1 had home once, t3 never → t3 at home.
    expect(r!.round).toEqual({ pairs: [{ white: "t3", black: "t1" }], byes: ["t2"] });
    expect([...r!.teams.keys()]).toEqual(["t1", "t2", "t3"]);
    expect(r!.teams.get("t3")!.lineup).toEqual([{ playerId: "c1", boardNumber: 1, active: false }]);
  });

  it("never converted: no pre-fill", async () => {
    roundFindMany.mockResolvedValue([{ roundNumber: 1, pairingSystem: "RR_TEAM", teamPairings: [] }]);
    const c = ctx({ rrMode: "manual" });
    (c as unknown as { activeStage: { pairingSystem: string } }).activeStage.pairingSystem = "RR_TEAM";
    expect(await notYetMetTeamRound(c)).toBeNull();
  });
});
