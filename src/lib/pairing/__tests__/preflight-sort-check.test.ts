import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: vi.fn() },
    team: { findMany: vi.fn() },
  },
}));

import { checkPairingOrder } from "../preflight-sort-check";
import { db } from "@/lib/db";

const mockDb = db as unknown as {
  player: { findMany: ReturnType<typeof vi.fn> };
  team: { findMany: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("checkPairingOrder — individual tournaments", () => {
  test("returns null when players are sorted (SWISS)", async () => {
    mockDb.player.findMany.mockResolvedValue([
      { id: "a", name: "A", startingRank: 1, ratingNational: 2200, ratingInternational: 0 },
      { id: "b", name: "B", startingRank: 2, ratingNational: 2000, ratingInternational: 0 },
    ]);
    const result = await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1);
    expect(result).toBeNull();
  });

  test("returns {players: true} when players are NOT sorted (SWISS)", async () => {
    mockDb.player.findMany.mockResolvedValue([
      { id: "a", name: "A", startingRank: 1, ratingNational: 1800, ratingInternational: 0 },
      { id: "b", name: "B", startingRank: 2, ratingNational: 2200, ratingInternational: 0 },
    ]);
    const result = await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1);
    expect(result).toEqual({ players: true });
  });

  test("covers ROUND_ROBIN (default rrSortOrder = rank) and WAM the same way", async () => {
    mockDb.player.findMany.mockResolvedValue([
      { id: "a", name: "A", startingRank: 1, ratingNational: 1000, ratingInternational: 0 },
      { id: "b", name: "B", startingRank: 2, ratingNational: 2000, ratingInternational: 0 },
    ]);
    for (const type of ["ROUND_ROBIN", "WAM"] as const) {
      const result = await checkPairingOrder("t1", type, "NATIONAL_RATING", 1);
      expect(result).toEqual({ players: true });
    }
  });

  test("selects the FIDE title (C.04.2 tiebreak) for the order check", async () => {
    mockDb.player.findMany.mockResolvedValue([
      { id: "a", name: "Adler", title: null, startingRank: 1, ratingNational: 2300, ratingInternational: 0 },
      { id: "b", name: "Zimmer", title: "FM", startingRank: 2, ratingNational: 2300, ratingInternational: 0 },
    ]);
    expect(await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1)).toEqual({
      players: true,
    });
    const call = mockDb.player.findMany.mock.calls[0][0] as {
      select: Record<string, unknown>;
    };
    expect(call.select).toMatchObject({ title: true });
  });

  test("respects tournament sortingDisplay", async () => {
    mockDb.player.findMany.mockResolvedValue([
      { id: "a", name: "A", startingRank: 1, ratingNational: 1000, ratingInternational: 2400 },
      { id: "b", name: "B", startingRank: 2, ratingNational: 2500, ratingInternational: 2200 },
    ]);
    expect(
      await checkPairingOrder("t1", "SWISS", "INTERNATIONAL_RATING", 1)
    ).toBeNull();
    expect(
      await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1)
    ).toEqual({ players: true });
  });

  test("only considers active players", async () => {
    mockDb.player.findMany.mockResolvedValue([]);
    await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1);
    const call = mockDb.player.findMany.mock.calls[0][0] as {
      where: Record<string, unknown>;
    };
    expect(call.where).toMatchObject({ tournamentId: "t1", active: true });
  });
});

describe("checkPairingOrder — nextRoundNumber guard", () => {
  test("returns null when nextRoundNumber > 1 (do not re-warn mid-tournament)", async () => {
    const result = await checkPairingOrder(
      "t1",
      "SWISS",
      "NATIONAL_RATING",
      2
    );
    expect(result).toBeNull();
    expect(mockDb.player.findMany).not.toHaveBeenCalled();
    expect(mockDb.team.findMany).not.toHaveBeenCalled();
  });

  test("returns null for nextRoundNumber >= 2 across all types", async () => {
    const types = [
      "SWISS",
      "ROUND_ROBIN",
      "WAM",
      "KNOCKOUT",
      "SWISS_TEAM",
      "RR_TEAM",
      "KNOCKOUT_TEAM",
    ];
    for (const type of types) {
      expect(await checkPairingOrder("t1", type, "NATIONAL_RATING", 2)).toBeNull();
      expect(await checkPairingOrder("t1", type, "NATIONAL_RATING", 5)).toBeNull();
    }
    expect(mockDb.player.findMany).not.toHaveBeenCalled();
    expect(mockDb.team.findMany).not.toHaveBeenCalled();
  });

  test("runs check only when nextRoundNumber === 1", async () => {
    mockDb.player.findMany.mockResolvedValue([
      { id: "a", name: "A", startingRank: 1, ratingNational: 1500, ratingInternational: 0 },
      { id: "b", name: "B", startingRank: 2, ratingNational: 2000, ratingInternational: 0 },
    ]);
    expect(
      await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1)
    ).toEqual({ players: true });
  });
});

describe("checkPairingOrder — team tournaments", () => {
  const nrn = 1;
  test("returns null when team list and board order are both sorted", async () => {
    mockDb.team.findMany.mockResolvedValue([
      {
        id: "b",
        name: "Bravo",
        startingRank: 1,
        members: [
          {
            boardNumber: 1,
            player: { ratingNational: 2600, ratingInternational: 0 },
          },
          {
            boardNumber: 2,
            player: { ratingNational: 2500, ratingInternational: 0 },
          },
        ],
      },
      {
        id: "a",
        name: "Alpha",
        startingRank: 2,
        members: [
          {
            boardNumber: 1,
            player: { ratingNational: 2400, ratingInternational: 0 },
          },
          {
            boardNumber: 2,
            player: { ratingNational: 2200, ratingInternational: 0 },
          },
        ],
      },
    ]);
    const result = await checkPairingOrder("t1", "SWISS_TEAM", "NATIONAL_RATING", nrn);
    expect(result).toBeNull();
  });

  test("flags teamOrder when teams are not sorted by avg rating", async () => {
    mockDb.team.findMany.mockResolvedValue([
      {
        id: "a",
        name: "Alpha",
        startingRank: 1,
        members: [
          { boardNumber: 1, player: { ratingNational: 2100, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 2000, ratingInternational: 0 } },
        ],
      },
      {
        id: "b",
        name: "Bravo",
        startingRank: 2,
        members: [
          { boardNumber: 1, player: { ratingNational: 2600, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 2500, ratingInternational: 0 } },
        ],
      },
    ]);
    const result = await checkPairingOrder("t1", "SWISS_TEAM", "NATIONAL_RATING", nrn);
    expect(result).toEqual({ teamOrder: true });
  });

  test("flags boardOrder when one team has wrong board order", async () => {
    mockDb.team.findMany.mockResolvedValue([
      {
        id: "a",
        name: "Alpha",
        startingRank: 1,
        members: [
          { boardNumber: 1, player: { ratingNational: 2000, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 2400, ratingInternational: 0 } },
        ],
      },
    ]);
    const result = await checkPairingOrder("t1", "SWISS_TEAM", "NATIONAL_RATING", nrn);
    expect(result).toEqual({
      boardOrder: [{ teamId: "a", teamName: "Alpha" }],
    });
  });

  test("flags both when both are wrong", async () => {
    mockDb.team.findMany.mockResolvedValue([
      {
        id: "a",
        name: "Alpha",
        startingRank: 1,
        members: [
          { boardNumber: 1, player: { ratingNational: 2000, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 2100, ratingInternational: 0 } },
        ],
      },
      {
        id: "b",
        name: "Bravo",
        startingRank: 2,
        members: [
          { boardNumber: 1, player: { ratingNational: 2500, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 2400, ratingInternational: 0 } },
        ],
      },
    ]);
    const result = await checkPairingOrder("t1", "SWISS_TEAM", "NATIONAL_RATING", nrn);
    expect(result).toEqual({
      teamOrder: true,
      boardOrder: [{ teamId: "a", teamName: "Alpha" }],
    });
  });

  test("covers RR_TEAM (default rrSortOrder = rank) the same way", async () => {
    mockDb.team.findMany.mockResolvedValue([
      {
        id: "a",
        name: "A",
        startingRank: 1,
        members: [
          { boardNumber: 1, player: { ratingNational: 1500, ratingInternational: 0 } },
        ],
      },
      {
        id: "b",
        name: "B",
        startingRank: 2,
        members: [
          { boardNumber: 1, player: { ratingNational: 2500, ratingInternational: 0 } },
        ],
      },
    ]);
    const result = await checkPairingOrder("t1", "RR_TEAM", "NATIONAL_RATING", nrn);
    expect(result).toEqual({ teamOrder: true });
  });
});

// ─── Type-aware scope (docs/plans/pre-r1-sort-transparency.md, table A) ─────

const UNSORTED_PLAYERS = [
  { id: "a", name: "A", title: null, startingRank: 1, ratingNational: 1000, ratingInternational: 0 },
  { id: "b", name: "B", title: null, startingRank: 2, ratingNational: 2000, ratingInternational: 0 },
];

/** Team list unsorted (weak team first) AND board order wrong in "Weak". */
const UNSORTED_TEAMS = [
  {
    id: "w",
    name: "Weak",
    startingRank: 1,
    members: [
      { boardNumber: 1, player: { ratingNational: 1400, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: 1600, ratingInternational: 0 } },
    ],
  },
  {
    id: "s",
    name: "Strong",
    startingRank: 2,
    members: [
      { boardNumber: 1, player: { ratingNational: 2500, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: 2400, ratingInternational: 0 } },
    ],
  },
];

describe("checkPairingOrder — type-aware scope, all seven types", () => {
  beforeEach(() => {
    mockDb.player.findMany.mockResolvedValue(UNSORTED_PLAYERS);
    mockDb.team.findMany.mockResolvedValue(UNSORTED_TEAMS);
  });

  test("SWISS: order always checked", async () => {
    expect(await checkPairingOrder("t1", "SWISS", "NATIONAL_RATING", 1)).toEqual({ players: true });
  });

  test("WAM: order always checked (Berger position inside the group)", async () => {
    expect(await checkPairingOrder("t1", "WAM", "NATIONAL_RATING", 1)).toEqual({ players: true });
  });

  test("ROUND_ROBIN: checked only for rrSortOrder = rank", async () => {
    expect(
      await checkPairingOrder("t1", "ROUND_ROBIN", "NATIONAL_RATING", 1, { rrSortOrder: "rank" })
    ).toEqual({ players: true });
    expect(
      await checkPairingOrder("t1", "ROUND_ROBIN", "NATIONAL_RATING", 1, { rrSortOrder: "rating" })
    ).toBeNull();
    expect(
      await checkPairingOrder("t1", "ROUND_ROBIN", "NATIONAL_RATING", 1, { rrSortOrder: "random" })
    ).toBeNull();
  });

  test("ROUND_ROBIN with rrMode = manual is never checked (arbiter pairs by hand)", async () => {
    expect(
      await checkPairingOrder("t1", "ROUND_ROBIN", "NATIONAL_RATING", 1, {
        rrSortOrder: "rank",
        rrMode: "manual",
      })
    ).toBeNull();
  });

  test("KNOCKOUT: never checked — the generator seeds per koSeedingMethod (MANUAL seeds stay untouched)", async () => {
    expect(await checkPairingOrder("t1", "KNOCKOUT", "NATIONAL_RATING", 1)).toBeNull();
    expect(mockDb.player.findMany).not.toHaveBeenCalled();
  });

  test("SWISS_TEAM: team order and board order both checked", async () => {
    expect(await checkPairingOrder("t1", "SWISS_TEAM", "NATIONAL_RATING", 1)).toEqual({
      teamOrder: true,
      boardOrder: [{ teamId: "w", teamName: "Weak" }],
    });
  });

  test("RR_TEAM: team order only for rrSortOrder = rank; board order always", async () => {
    expect(
      await checkPairingOrder("t1", "RR_TEAM", "NATIONAL_RATING", 1, { rrSortOrder: "rank" })
    ).toEqual({
      teamOrder: true,
      boardOrder: [{ teamId: "w", teamName: "Weak" }],
    });
    for (const rrSortOrder of ["rating", "random"]) {
      expect(
        await checkPairingOrder("t1", "RR_TEAM", "NATIONAL_RATING", 1, { rrSortOrder })
      ).toEqual({ boardOrder: [{ teamId: "w", teamName: "Weak" }] });
    }
  });

  test("KNOCKOUT_TEAM: team order never checked, board order still flagged", async () => {
    expect(await checkPairingOrder("t1", "KNOCKOUT_TEAM", "NATIONAL_RATING", 1)).toEqual({
      boardOrder: [{ teamId: "w", teamName: "Weak" }],
    });
  });

  test("KNOCKOUT_TEAM with correct boards but an unsorted team list → null", async () => {
    mockDb.team.findMany.mockResolvedValue([
      {
        ...UNSORTED_TEAMS[0],
        members: [
          { boardNumber: 1, player: { ratingNational: 1600, ratingInternational: 0 } },
          { boardNumber: 2, player: { ratingNational: 1400, ratingInternational: 0 } },
        ],
      },
      UNSORTED_TEAMS[1],
    ]);
    expect(await checkPairingOrder("t1", "KNOCKOUT_TEAM", "NATIONAL_RATING", 1)).toBeNull();
  });
});
