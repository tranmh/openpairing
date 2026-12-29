/**
 * The pairing screen in the playing hall (kiosk): which round it shows while
 * the arbiter pairs and enters results, for all seven types — no round yet,
 * a round robin whose whole schedule is PAIRED from the start, a round in
 * progress with partial results, byes and withdrawn players, WAM groups.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findMany: vi.fn() },
    player: { findMany: vi.fn(async () => []) },
    categoryConfig: { findUnique: vi.fn() },
    pairing: { findMany: vi.fn() },
    teamPairing: { findMany: vi.fn() },
    // Team leagues (Phase 3): the match facts' round days and club venues (none).
    roundSchedule: { findMany: vi.fn(async () => []) },
    clubVenue: { findMany: vi.fn(async () => []) },
    broadcastGame: { findMany: vi.fn(async () => []) },
    stage: { findMany: vi.fn(async () => []) },
    stageSlot: { findMany: vi.fn(async () => []) },
    stageGroup: { findMany: vi.fn(async () => []) },
  },
}));

import { db } from "@/lib/db";
import { getLatestResultsSnapshot, getPairingsSnapshot } from "@/lib/kiosk/snapshots";

const mockTournament = vi.mocked(db.tournament.findUnique);
const mockRounds = vi.mocked(db.round.findMany);
const mockPairings = vi.mocked(db.pairing.findMany);
const mockTeamPairings = vi.mocked(db.teamPairing.findMany);

type Status = "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED";
const TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const TEAM = new Set(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);

function meta(type: string) {
  return {
    id: "t1",
    name: "Hallenturnier",
    type,
    rounds: 7,
    koBracketFormat: null,
    koGrandFinalMode: null,
    ratedFide: false,
    fideRatingType: "NONE",
    sortingDisplay: "NATIONAL_RATING",
    chess960: false,
    chess960Mode: null,
    chess960Sp: null,
    koTotalRounds: null,
  };
}

function rounds(...statuses: Status[]) {
  return statuses.map((status, i) => ({
    id: `r${i + 1}`,
    roundNumber: i + 1,
    status,
    chess960Sp: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
  }));
}

function pairing(id: string, board: number, white: [string, string, string | null], black: [string, string, string | null] | null, result = "NOT_PLAYED") {
  return {
    id,
    boardNumber: board,
    whitePlayer: { id: white[0], name: white[1], group: white[2] },
    blackPlayer: black ? { id: black[0], name: black[1], group: black[2] } : null,
    result,
    chess960Sp: null,
  };
}

function setup(type: string, statuses: Status[]) {
  mockTournament.mockResolvedValue(meta(type) as never);
  mockRounds.mockResolvedValue(rounds(...statuses) as never);
  mockPairings.mockResolvedValue([] as never);
  mockTeamPairings.mockResolvedValue([] as never);
}

/** The round id the builder read its games for. */
function roundRead(): string | undefined {
  const call = mockPairings.mock.calls[0] ?? mockTeamPairings.mock.calls[0];
  return (call?.[0] as { where: { roundId: string } } | undefined)?.where.roundId;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("which round the hall screen shows", () => {
  it.each(TYPES)("%s · no round yet: the empty variant, no game read", async (type) => {
    setup(type, []);
    const snap = await getPairingsSnapshot("t1");
    expect(snap.variant).toBe("empty");
    expect(mockPairings).not.toHaveBeenCalled();
    expect(mockTeamPairings).not.toHaveBeenCalled();
  });

  it.each(TYPES)("%s · only a PENDING placeholder: still empty", async (type) => {
    setup(type, ["PENDING"]);
    expect((await getPairingsSnapshot("t1")).variant).toBe("empty");
  });

  it.each(["ROUND_ROBIN", "RR_TEAM", "WAM"])(
    "%s · whole schedule PAIRED at once, round 1 in progress: round 1 is shown, not the last round",
    async (type) => {
      setup(type, ["IN_PROGRESS", "PAIRED", "PAIRED", "PAIRED", "PAIRED"]);
      const snap = await getPairingsSnapshot("t1");
      if (snap.variant === "empty") throw new Error("expected a round");
      expect(snap.round).toBe(1);
      expect(roundRead()).toBe("r1");
    },
  );

  it.each(["ROUND_ROBIN", "RR_TEAM"])(
    "%s · rounds 1–2 completed, 3–7 PAIRED: round 3 (the one being played)",
    async (type) => {
      setup(type, ["COMPLETED", "COMPLETED", "PAIRED", "PAIRED", "PAIRED", "PAIRED", "PAIRED"]);
      const snap = await getPairingsSnapshot("t1");
      if (snap.variant === "empty") throw new Error();
      expect(snap.round).toBe(3);
      expect(snap.roundStatus).toBe("PAIRED");
    },
  );

  it.each(TYPES)("%s · every round completed: the last completed round", async (type) => {
    setup(type, ["COMPLETED", "COMPLETED", "COMPLETED"]);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant === "empty") throw new Error();
    expect(snap.round).toBe(3);
    expect(snap.roundStatus).toBe("COMPLETED");
  });

  it("SWISS · round 4 in progress after three completed: round 4", async () => {
    setup("SWISS", ["COMPLETED", "COMPLETED", "COMPLETED", "IN_PROGRESS"]);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant === "empty") throw new Error();
    expect(snap.round).toBe(4);
    expect(snap.availableRounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4]);
  });

  it("SWISS · the next round's PENDING placeholder is not offered", async () => {
    setup("SWISS", ["COMPLETED", "PENDING"]);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant === "empty") throw new Error();
    expect(snap.round).toBe(1);
    expect(snap.availableRounds).toEqual([{ roundNumber: 1, status: "COMPLETED" }]);
  });

  it("a selected round that is still PENDING falls back to a paired round (never an empty pairing board)", async () => {
    setup("SWISS", ["COMPLETED", "COMPLETED", "PENDING"]);
    const snap = await getPairingsSnapshot("t1", 3);
    if (snap.variant === "empty") throw new Error();
    expect(snap.round).toBe(2);
    expect(snap.roundStatus).toBe("COMPLETED");
    expect(roundRead()).toBe("r2");
  });

  it("a selected completed earlier round is shown with its status", async () => {
    setup("ROUND_ROBIN", ["COMPLETED", "IN_PROGRESS", "PAIRED"]);
    const snap = await getPairingsSnapshot("t1", 1);
    if (snap.variant === "empty") throw new Error();
    expect(snap.round).toBe(1);
    expect(snap.roundStatus).toBe("COMPLETED");
  });

  it("a selected later scheduled round of a round robin can be previewed", async () => {
    setup("ROUND_ROBIN", ["IN_PROGRESS", "PAIRED", "PAIRED"]);
    const snap = await getPairingsSnapshot("t1", 3);
    if (snap.variant === "empty") throw new Error();
    expect(snap.round).toBe(3);
  });

  it.each(TYPES)("%s · team types read team matches, the others games", async (type) => {
    setup(type, ["PAIRED"]);
    const snap = await getPairingsSnapshot("t1");
    if (TEAM.has(type)) {
      expect(snap.variant).toBe("team");
      expect(mockTeamPairings).toHaveBeenCalledTimes(1);
      expect(mockPairings).not.toHaveBeenCalled();
    } else {
      expect(snap.variant).toBe(type === "WAM" ? "wam" : "individual");
      expect(mockPairings).toHaveBeenCalledTimes(1);
    }
  });
});

describe("what the pairing rows say", () => {
  it("a round in progress with partial results keeps entered results and NOT_PLAYED side by side", async () => {
    setup("SWISS", ["IN_PROGRESS"]);
    mockPairings.mockResolvedValue([
      pairing("g1", 1, ["a", "Anna", null], ["b", "Bert", null], "WHITE_WIN"),
      pairing("g2", 2, ["c", "Cem", null], ["d", "Dana", null]),
      pairing("g3", 3, ["e", "Eva", null], null, "BYE"),
    ] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error();
    expect(snap.pairings.map((p) => p.result)).toEqual(["WHITE_WIN", "NOT_PLAYED", "BYE"]);
    expect(snap.pairings[2].blackPlayer).toBeNull();
  });

  it("a half-point bye of a withdrawn player shows without opponent", async () => {
    setup("SWISS", ["PAIRED"]);
    mockPairings.mockResolvedValue([pairing("g9", 9, ["w", "Withdrawn W.", null], null, "ZERO_POINT_BYE")] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error();
    expect(snap.pairings[0]).toMatchObject({ boardNumber: 9, blackPlayer: null, result: "ZERO_POINT_BYE" });
  });

  it("WAM groups are ordered with numbers as numbers ('Gruppe 2' before 'Gruppe 10')", async () => {
    setup("WAM", ["PAIRED"]);
    mockPairings.mockResolvedValue([
      pairing("g1", 1, ["a", "A", "Gruppe 10"], ["b", "B", "Gruppe 10"]),
      pairing("g2", 1, ["c", "C", "Gruppe 2"], ["d", "D", "Gruppe 2"]),
      pairing("g3", 1, ["e", "E", "Gruppe 1"], ["f", "F", "Gruppe 1"]),
    ] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "wam") throw new Error();
    expect(snap.groups.map((g) => g.groupName)).toEqual(["Gruppe 1", "Gruppe 2", "Gruppe 10"]);
  });

  it("WAM: a bye row lands in the group of the player with the bye", async () => {
    setup("WAM", ["PAIRED"]);
    mockPairings.mockResolvedValue([
      pairing("g1", 1, ["a", "A", "U10"], ["b", "B", "U10"]),
      pairing("g2", 2, ["c", "C", "U10"], null, "BYE"),
      pairing("g3", 1, ["d", "D", "U12"], ["e", "E", "U12"]),
    ] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "wam") throw new Error();
    expect(snap.groups.map((g) => [g.groupName, g.pairings.length])).toEqual([
      ["U10", 2],
      ["U12", 1],
    ]);
  });

  it("very long player names are passed through untruncated (the view decides how to wrap)", async () => {
    setup("SWISS", ["PAIRED"]);
    const long = "Wolfgang Amadeus Theophilus Maximilian von Hohenzollern-Sigmaringen ".repeat(4).trim();
    mockPairings.mockResolvedValue([pairing("g1", 1, ["a", long, null], ["b", "B", null])] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "individual") throw new Error();
    expect(snap.pairings[0].whitePlayer.name).toBe(long);
  });

  it("a team bye has no away team and its boards keep an empty black side", async () => {
    setup("SWISS_TEAM", ["PAIRED"]);
    mockTeamPairings.mockResolvedValue([
      {
        id: "m1",
        homeTeam: { id: "T1", name: "SK Nord" },
        awayTeam: null,
        homeScore: 0,
        awayScore: 0,
        boardPairings: [],
      },
    ] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "team") throw new Error();
    expect(snap.teamPairings[0].awayTeam).toBeNull();
  });

  it("a team board the short team could not staff shows an empty white name, not a crash", async () => {
    setup("RR_TEAM", ["IN_PROGRESS"]);
    mockTeamPairings.mockResolvedValue([
      {
        id: "m1",
        homeTeam: { id: "T1", name: "A" },
        awayTeam: { id: "T2", name: "B" },
        homeScore: 0,
        awayScore: 1,
        boardPairings: [
          { id: "bp1", boardNumber: 4, whitePlayer: null, blackPlayer: { name: "Bea" }, result: "BLACK_WIN_FORFEIT", chess960Sp: null },
        ],
      },
    ] as never);
    const snap = await getPairingsSnapshot("t1");
    if (snap.variant !== "team") throw new Error();
    expect(snap.teamPairings[0].boards[0]).toMatchObject({ whitePlayerName: "", blackPlayerName: "Bea", result: "BLACK_WIN_FORFEIT" });
  });
});

describe("latest results ticker", () => {
  it.each([
    ["SWISS", "individual"],
    ["ROUND_ROBIN", "individual"],
    ["WAM", "individual"],
    ["KNOCKOUT", "individual"],
    ["SWISS_TEAM", "team-match"],
    ["RR_TEAM", "team-match"],
    ["KNOCKOUT_TEAM", "team-match"],
  ] as const)("%s entries are %s", async (type, kind) => {
    setup(type, []);
    const at = new Date("2026-12-01T10:00:00Z");
    mockPairings.mockResolvedValue([
      { id: "g1", boardNumber: 1, whitePlayer: { name: "A" }, blackPlayer: null, result: "BYE", round: { roundNumber: 1 }, updatedAt: at },
    ] as never);
    mockTeamPairings.mockResolvedValue([
      { id: "m1", homeTeam: { name: "H" }, awayTeam: null, homeScore: 2, awayScore: 0, round: { roundNumber: 1 }, updatedAt: at },
    ] as never);
    const snap = await getLatestResultsSnapshot("t1");
    expect(snap.entries).toHaveLength(1);
    expect(snap.entries[0].kind).toBe(kind);
    expect(snap.entries[0].updatedAt).toBe("2026-12-01T10:00:00.000Z");
  });

  it("individual ticker never asks for NOT_PLAYED games (a round just paired shows no fake results)", async () => {
    setup("SWISS", []);
    await getLatestResultsSnapshot("t1");
    expect(mockPairings.mock.calls[0][0]).toMatchObject({ where: { result: { not: "NOT_PLAYED" }, round: { tournamentId: "t1" } } });
  });

  // Decision D7-4: byes are not results; the ticker lists games between two players.
  it("individual ticker never asks for byes (a round just paired with a bye shows nothing)", async () => {
    setup("SWISS", []);
    await getLatestResultsSnapshot("t1");
    expect(mockPairings.mock.calls[0][0]).toMatchObject({ where: { blackPlayerId: { not: null } } });
  });

  it.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)(
    "%s ticker skips the bye match and a match decided only by a board without opponent",
    async (type) => {
      setup(type, []);
      await getLatestResultsSnapshot("t1");
      const where = (mockTeamPairings.mock.calls[0][0] as { where: Record<string, unknown> }).where;
      expect(where.awayTeamId).toEqual({ not: null });
      expect(where.OR).toContainEqual({
        boardPairings: { some: { result: { not: "NOT_PLAYED" }, blackPlayerId: { not: null } } },
      });
    },
  );

  it("team ticker reads only rounds in progress or completed, keeping all-forfeit 0–0 matches", async () => {
    setup("RR_TEAM", []);
    await getLatestResultsSnapshot("t1");
    const where = (mockTeamPairings.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where.round).toEqual({ tournamentId: "t1", status: { in: ["IN_PROGRESS", "COMPLETED"] } });
    expect(where.OR).toEqual([
      { isForfeit: true },
      { boardPairings: { some: { result: { not: "NOT_PLAYED" }, blackPlayerId: { not: null } } } },
    ]);
  });
});
