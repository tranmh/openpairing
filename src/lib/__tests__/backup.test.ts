import { describe, test, expect, vi, beforeEach } from "vitest";
import { buildTournamentData, buildPlayerData, buildTeamData, TOURNAMENT_CHILD_MODELS } from "../backup";
import { backupSchema } from "../validations/backup";

// Mock the db module for createAutoBackup tests
vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(),
    },
    tournamentBackup: {
      create: vi.fn(),
    },
  },
}));

// --- backupSchema validation ---

function makeValidBackup(overrides: Record<string, unknown> = {}) {
  return {
    version: "1.0",
    exportedAt: "2026-04-05T10:00:00.000Z",
    tournament: {
      name: "Test Open",
      type: "SWISS",
      status: "SETUP",
      timeControlType: "STANDARD",
      rounds: 7,
      ratedFide: false,
      ratedNational: true,
      pointsForBye: 1,
    },
    players: [
      { startingRank: 1, name: "Alice" },
      { startingRank: 2, name: "Bob" },
    ],
    ...overrides,
  };
}

describe("backupSchema", () => {
  test("accepts a valid minimal backup", () => {
    const result = backupSchema.safeParse(makeValidBackup());
    expect(result.success).toBe(true);
  });

  test("accepts backup with all optional arrays", () => {
    const result = backupSchema.safeParse(makeValidBackup({
      teams: [{ startingRank: 1, name: "Team A", members: [{ boardNumber: 1, playerRank: 1 }] }],
      rounds: [{ roundNumber: 1, status: "PAIRED", pairings: [] }],
      tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ", priority: 1 }],
      categoryConfigs: [{ type: "AGE", name: "U18", maxValue: 18, priority: 1 }],
      roundSchedules: [{ roundNumber: 1, dateTime: "2026-04-05T09:00:00.000Z" }],
      reportLayouts: [],
      forbiddenPairs: [],
      prizeConfigs: [],
    }));
    expect(result.success).toBe(true);
  });

  test("rejects missing tournament name", () => {
    const backup = makeValidBackup();
    delete (backup.tournament as Record<string, unknown>).name;
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects invalid tournament type", () => {
    const backup = makeValidBackup();
    (backup.tournament as Record<string, unknown>).type = "INVALID";
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects invalid tournament status", () => {
    const backup = makeValidBackup();
    (backup.tournament as Record<string, unknown>).status = "UNKNOWN";
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects missing players array", () => {
    const { players: _players, ...backup } = makeValidBackup();
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects player without name", () => {
    const backup = makeValidBackup({
      players: [{ startingRank: 1 }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects player without startingRank", () => {
    const backup = makeValidBackup({
      players: [{ name: "Alice" }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("accepts empty players array", () => {
    const result = backupSchema.safeParse(makeValidBackup({ players: [] }));
    expect(result.success).toBe(true);
  });

  test("rejects invalid round status", () => {
    const backup = makeValidBackup({
      rounds: [{ roundNumber: 1, status: "INVALID", pairings: [] }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("allows passthrough fields on tournament", () => {
    const backup = makeValidBackup();
    (backup.tournament as Record<string, unknown>).chiefArbiter = "John Doe";
    (backup.tournament as Record<string, unknown>).location = "Berlin";
    const result = backupSchema.safeParse(backup);
    expect(result.success).toBe(true);
    if (result.success) {
      expect((result.data.tournament as Record<string, unknown>).chiefArbiter).toBe("John Doe");
    }
  });
});

// --- buildTournamentData ---

describe("buildTournamentData", () => {
  test("maps all required fields", () => {
    const data = buildTournamentData({
      name: "Test Open",
      type: "SWISS",
      status: "SETUP",
      timeControlType: "RAPID",
      rounds: 5,
      ratedFide: true,
      ratedNational: false,
      pointsForBye: 0.5,
    });
    expect(data.name).toBe("Test Open");
    expect(data.type).toBe("SWISS");
    expect(data.status).toBe("SETUP");
    expect(data.timeControlType).toBe("RAPID");
    expect(data.rounds).toBe(5);
    expect(data.ratedFide).toBe(true);
    expect(data.ratedNational).toBe(false);
    expect(data.pointsForBye).toBe(0.5);
  });

  test("applies defaults for optional fields", () => {
    const data = buildTournamentData({
      name: "Minimal",
      type: "ROUND_ROBIN",
      status: "COMPLETED",
      rounds: 3,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
    });
    expect(data.timeControlType).toBe("STANDARD");
    expect(data.boardCount).toBe(1);
    expect(data.ratingMinForRtg0).toBe(1000);
    expect(data.sortingDisplay).toBe("NATIONAL_RATING");
    expect(data.colorForHome).toBe("WHITE");
    expect(data.allBoardsSameColor).toBe(false);
    expect(data.pairingsAccordingTo).toBe("GAME_POINTS_1_HALF_0");
    expect(data.matchPointsForBye).toBe(0);
    expect(data.replays).toBe(1);
    expect(data.rrSortOrder).toBe("rank");
    expect(data.rrMode).toBe("standard");
    expect(data.sortStartRankAuto).toBe(true);
    expect(data.checkBoardOrder).toBe(true);
    expect(data.manualPairingAlways).toBe(false);
    expect(data.enterResultsExcluded).toBe(false);
    expect(data.accelerationType).toBe("NONE");
    expect(data.initialColor).toBe("AUTO");
    expect(data.clubProtection).toBe(false);
    expect(data.prizeCurrency).toBe("EUR");
    expect(data.prizeSplitMethod).toBe("HORT");
  });

  test("converts date strings to Date objects", () => {
    const data = buildTournamentData({
      name: "Dated",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      dateFrom: "2026-04-01T00:00:00.000Z",
      dateTo: "2026-04-03T00:00:00.000Z",
      cutoffDate: "2026-03-15T00:00:00.000Z",
    });
    expect(data.dateFrom).toBeInstanceOf(Date);
    expect(data.dateTo).toBeInstanceOf(Date);
    expect(data.cutoffDate).toBeInstanceOf(Date);
    expect(data.dateFrom!.toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });

  test("sets null for missing date fields", () => {
    const data = buildTournamentData({
      name: "No Dates",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
    });
    expect(data.dateFrom).toBeNull();
    expect(data.dateTo).toBeNull();
    expect(data.cutoffDate).toBeNull();
  });

  test("sets null for missing nullable string fields", () => {
    const data = buildTournamentData({
      name: "Minimal",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
    });
    expect(data.remarks).toBeNull();
    expect(data.organizer).toBeNull();
    expect(data.website).toBeNull();
    expect(data.email).toBeNull();
    expect(data.timeControl).toBeNull();
    expect(data.director).toBeNull();
    expect(data.chiefArbiter).toBeNull();
    expect(data.federation).toBeNull();
    expect(data.location).toBeNull();
    expect(data.ageGroups).toBeNull();
  });

  test("preserves provided nullable string fields", () => {
    const data = buildTournamentData({
      name: "Full",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      organizer: "Chess Club",
      chiefArbiter: "John Doe",
      location: "Berlin",
      federation: "GER",
    });
    expect(data.organizer).toBe("Chess Club");
    expect(data.chiefArbiter).toBe("John Doe");
    expect(data.location).toBe("Berlin");
    expect(data.federation).toBe("GER");
  });
});

// --- buildPlayerData ---

describe("buildPlayerData", () => {
  test("maps all player fields", () => {
    const data = buildPlayerData({
      startingRank: 1,
      name: "Alice",
      title: "WGM",
      ratingNational: 2100,
      ratingInternational: 2050,
      fideId: "12345678",
      nationalId: "DE-001",
      birthDate: "2000-05-15T00:00:00.000Z",
      federation: "GER",
      sex: "F",
      club: "SC Berlin",
      clubNumber: "C001",
      kFactor: "20",
      group: "A",
      type: "standard",
      boardNumberPair: "1",
      rankCorrection: "0",
      pointsAdd: "0",
      active: true,
    }, "tournament-1");
    expect(data.name).toBe("Alice");
    expect(data.title).toBe("WGM");
    expect(data.ratingNational).toBe(2100);
    expect(data.ratingInternational).toBe(2050);
    expect(data.fideId).toBe("12345678");
    // An ISO string, as the JSON file holds it: Prisma takes it for a DateTime.
    expect(data.birthDate).toBe("2000-05-15T00:00:00.000Z");
    expect(data.federation).toBe("GER");
    expect(data.sex).toBe("F");
    expect(data.club).toBe("SC Berlin");
    expect(data.startingRank).toBe(1);
    expect(data.active).toBe(true);
    expect(data.tournamentId).toBe("tournament-1");
  });

  // A column an older backup does not carry is left out of the insert, so the
  // column default applies (NULL, rating 0, active true, …) — the same values
  // the hand-written defaults used to spell out.
  test("leaves the columns an older backup lacks to their defaults", () => {
    const data = buildPlayerData({
      startingRank: 1,
      name: "Bob",
    }, "t-1");
    expect(data).toEqual({ startingRank: 1, name: "Bob", tournamentId: "t-1" });
  });

  test("never takes a profile link or claim code (only the same-tournament writer does)", () => {
    const data = buildPlayerData({ startingRank: 1, name: "Bob", userId: "u1", claimCode: "ABC", email: "bob@example.org" }, "t-1");
    expect(data).not.toHaveProperty("userId");
    expect(data).not.toHaveProperty("claimCode");
    expect(data.email).toBe("bob@example.org");
  });
});

// --- buildTeamData ---

describe("buildTeamData", () => {
  test("maps team fields", () => {
    const data = buildTeamData({
      startingRank: 1,
      name: "Team Alpha",
      shortName: "TA",
    }, "t-1");
    expect(data.name).toBe("Team Alpha");
    expect(data.shortName).toBe("TA");
    expect(data.startingRank).toBe(1);
    expect(data.tournamentId).toBe("t-1");
  });

  test("leaves shortName to its default (NULL) when the backup lacks it", () => {
    const data = buildTeamData({
      startingRank: 2,
      name: "Team Beta",
    }, "t-1");
    expect(data).not.toHaveProperty("shortName");
  });

  // docs/plans/arbiter-flexibility.md, Phase 2: a withdrawn team stays withdrawn
  // after a restore; backups taken before Team.active existed restore active.
  test("carries the withdrawn state; a backup without it restores the team active", () => {
    expect(buildTeamData({ startingRank: 3, name: "Gamma", active: false }, "t-1").active).toBe(false);
    // Absent: the column default (active) applies.
    expect(buildTeamData({ startingRank: 4, name: "Delta" }, "t-1")).not.toHaveProperty("active");
  });
});

describe("buildBackupJson exports the system that paired each round", () => {
  test("rounds[].pairingSystem is written (null stays null) and validates", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
      name: "Converted", type: "SWISS", status: "IN_PROGRESS", rounds: 5,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD", boardCount: 1,
      players: [],
      teams: [],
      roundsList: [
        { roundNumber: 1, status: "COMPLETED", koBracketType: null, koRoundIndex: null, pairingSystem: "ROUND_ROBIN", pairings: [], teamPairings: [] },
        { roundNumber: 2, status: "PAIRED", koBracketType: null, koRoundIndex: null, pairingSystem: null, pairings: [], teamPairings: [] },
      ],
      tiebreakConfigs: [], categoryConfigs: [], roundSchedules: [],
      reportLayouts: [], forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("conv-1");
    expect(backup!.rounds.map((r) => (r as { pairingSystem?: unknown }).pairingSystem)).toEqual(["ROUND_ROBIN", null]);
    expect(backupSchema.safeParse(backup).success).toBe(true);
    expect(
      backupSchema.safeParse({ ...backup, rounds: [{ ...backup!.rounds[0], pairingSystem: "NOT_A_SYSTEM" }] }).success,
    ).toBe(false);
  });
});

describe("buildBackupJson exports the team withdrawn state and hand-placed team matches", () => {
  test("teams[].active and teamPairings[].isManual are written", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
      name: "Team Test", type: "SWISS_TEAM", status: "IN_PROGRESS", rounds: 5,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD", boardCount: 1,
      players: [
        { id: "p1", startingRank: 1, name: "A", ratingNational: 0, ratingInternational: 0, active: true },
        { id: "p2", startingRank: 2, name: "B", ratingNational: 0, ratingInternational: 0, active: true },
      ],
      teams: [
        { id: "ta", startingRank: 1, name: "Team A", shortName: null, active: true, members: [{ boardNumber: 1, playerId: "p1" }] },
        { id: "tb", startingRank: 2, name: "Team B", shortName: null, active: false, members: [{ boardNumber: 1, playerId: "p2" }] },
      ],
      roundsList: [{
        roundNumber: 1, status: "PAIRED", koBracketType: null, koRoundIndex: null,
        pairings: [],
        teamPairings: [{
          homeTeamId: "ta", awayTeamId: "tb", homeScore: 0, awayScore: 0, isForfeit: false,
          isManual: true, koBracketSlot: null, koMatchNumber: null,
          boardPairings: [{ boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED", chess960Sp: null }],
        }],
      }],
      tiebreakConfigs: [], categoryConfigs: [], roundSchedules: [],
      reportLayouts: [], forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("team-1");

    expect(backup!.teams!.map((t) => (t as { active?: boolean }).active)).toEqual([true, false]);
    expect((backup!.rounds[0].teamPairings![0] as { isManual?: boolean }).isManual).toBe(true);
    const parsed = backupSchema.safeParse(backup);
    expect(parsed.success).toBe(true);
  });

  // Final review, finding 4: team matches have a stable order (matchNumber).
  test("teamPairings[] are read in match order and carry matchNumber", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
      name: "Team Order", type: "SWISS_TEAM", status: "IN_PROGRESS", rounds: 5,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD", boardCount: 1,
      players: [
        { id: "p1", startingRank: 1, name: "A", ratingNational: 0, ratingInternational: 0, active: true },
        { id: "p2", startingRank: 2, name: "B", ratingNational: 0, ratingInternational: 0, active: true },
      ],
      teams: [
        { id: "ta", startingRank: 1, name: "Team A", shortName: null, active: true, members: [{ boardNumber: 1, playerId: "p1" }] },
        { id: "tb", startingRank: 2, name: "Team B", shortName: null, active: true, members: [{ boardNumber: 1, playerId: "p2" }] },
      ],
      roundsList: [{
        roundNumber: 1, status: "PAIRED", koBracketType: null, koRoundIndex: null,
        pairings: [],
        teamPairings: [
          {
            homeTeamId: "ta", awayTeamId: "tb", homeScore: 0, awayScore: 0, isForfeit: false,
            isManual: false, matchNumber: 1, koBracketSlot: null, koMatchNumber: null, boardPairings: [],
          },
          {
            homeTeamId: "tb", awayTeamId: null, homeScore: 1, awayScore: 0, isForfeit: false,
            isManual: false, matchNumber: 2, koBracketSlot: null, koMatchNumber: null, boardPairings: [],
          },
        ],
      }],
      tiebreakConfigs: [], categoryConfigs: [], roundSchedules: [],
      reportLayouts: [], forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("team-order");

    const args = vi.mocked(db.tournament.findUnique).mock.calls.at(-1)![0] as unknown as {
      include: { roundsList: { include: { teamPairings: { orderBy: unknown } } } };
    };
    expect(args.include.roundsList.include.teamPairings.orderBy).toEqual([{ matchNumber: "asc" }, { id: "asc" }]);
    expect(backup!.rounds[0].teamPairings!.map((tp) => (tp as { matchNumber?: number }).matchNumber)).toEqual([1, 2]);
    expect(backupSchema.safeParse(backup).success).toBe(true);
  });
});

// --- TOURNAMENT_CHILD_MODELS (delete order for restore) ---

describe("TOURNAMENT_CHILD_MODELS", () => {
  test("includes all tournament child models that need deletion", () => {
    // These models have tournamentId FK and must be deleted during restore.
    // Missing any would cause FK constraint violations or orphaned data.
    expect(TOURNAMENT_CHILD_MODELS).toContain("round");
    expect(TOURNAMENT_CHILD_MODELS).toContain("team");
    expect(TOURNAMENT_CHILD_MODELS).toContain("player");
    expect(TOURNAMENT_CHILD_MODELS).toContain("tiebreakConfig");
    expect(TOURNAMENT_CHILD_MODELS).toContain("categoryConfig");
    expect(TOURNAMENT_CHILD_MODELS).toContain("roundSchedule");
    expect(TOURNAMENT_CHILD_MODELS).toContain("reportLayout");
    expect(TOURNAMENT_CHILD_MODELS).toContain("forbiddenPair");
    expect(TOURNAMENT_CHILD_MODELS).toContain("prizeConfig");
    expect(TOURNAMENT_CHILD_MODELS).toContain("registration");
    expect(TOURNAMENT_CHILD_MODELS).toContain("checkIn");
    expect(TOURNAMENT_CHILD_MODELS).toContain("magicLinkToken");
  });

  test("deletes registration before player (FK constraint)", () => {
    // Registration has a non-cascading FK to Player.
    // If player is deleted first, registrations with playerId set would violate FK.
    const regIdx = TOURNAMENT_CHILD_MODELS.indexOf("registration");
    const playerIdx = TOURNAMENT_CHILD_MODELS.indexOf("player");
    expect(regIdx).toBeLessThan(playerIdx);
  });

  test("deletes checkIn before player (FK constraint)", () => {
    // CheckIn references player — should be deleted before player even though
    // it has onDelete: Cascade, we want explicit ordering for clarity.
    const checkInIdx = TOURNAMENT_CHILD_MODELS.indexOf("checkIn");
    const playerIdx = TOURNAMENT_CHILD_MODELS.indexOf("player");
    expect(checkInIdx).toBeLessThan(playerIdx);
  });

  test("deletes forbiddenPair before player (FK constraint)", () => {
    const fpIdx = TOURNAMENT_CHILD_MODELS.indexOf("forbiddenPair");
    const playerIdx = TOURNAMENT_CHILD_MODELS.indexOf("player");
    expect(fpIdx).toBeLessThan(playerIdx);
  });

  test("deletes round before player (pairings reference players)", () => {
    // Round -> Pairing -> whitePlayerId/blackPlayerId
    // Deleting rounds cascades pairings, removing FK refs to players.
    const roundIdx = TOURNAMENT_CHILD_MODELS.indexOf("round");
    const playerIdx = TOURNAMENT_CHILD_MODELS.indexOf("player");
    expect(roundIdx).toBeLessThan(playerIdx);
  });
});

// --- buildTournamentData does not include identity fields ---

describe("buildTournamentData identity safety", () => {
  test("does not include id, createdById, or publicSlug", () => {
    const data = buildTournamentData({
      name: "Test",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      // Simulate a backup that sneaks in identity fields
      id: "should-not-appear",
      createdById: "should-not-appear",
      publicSlug: "sneaky-slug",
      createdAt: "2020-01-01T00:00:00.000Z",
    });
    expect(data).not.toHaveProperty("id");
    expect(data).not.toHaveProperty("createdById");
    expect(data).not.toHaveProperty("publicSlug");
    expect(data).not.toHaveProperty("createdAt");
  });
});

// --- buildPlayerData edge cases ---

describe("buildPlayerData edge cases", () => {
  test("handles zero ratings correctly (not defaulting to null)", () => {
    const data = buildPlayerData({
      startingRank: 1,
      name: "Unrated",
      ratingNational: 0,
      ratingInternational: 0,
    }, "t-1");
    expect(data.ratingNational).toBe(0);
    expect(data.ratingInternational).toBe(0);
  });

  test("handles false active flag (not defaulting to true)", () => {
    const data = buildPlayerData({
      startingRank: 1,
      name: "Withdrawn",
      active: false,
    }, "t-1");
    expect(data.active).toBe(false);
  });

  test("handles empty string fields (not coercing to null)", () => {
    const data = buildPlayerData({
      startingRank: 1,
      name: "Player",
      club: "",
      federation: "",
    }, "t-1");
    // Empty strings are truthy-ish in ?? but should pass through
    expect(data.club).toBe("");
    expect(data.federation).toBe("");
  });
});

// --- buildTournamentData edge cases ---

describe("buildTournamentData edge cases", () => {
  test("handles false boolean values (not defaulting to true)", () => {
    const data = buildTournamentData({
      name: "Test",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      sortStartRankAuto: false,
      checkBoardOrder: false,
    });
    expect(data.sortStartRankAuto).toBe(false);
    expect(data.checkBoardOrder).toBe(false);
  });

  test("handles zero numeric values (not defaulting)", () => {
    const data = buildTournamentData({
      name: "Test",
      type: "SWISS",
      status: "SETUP",
      rounds: 1,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 0,
      matchPointsForBye: 0,
      ratingMinForRtg0: 0,
    });
    expect(data.pointsForBye).toBe(0);
    expect(data.matchPointsForBye).toBe(0);
    expect(data.ratingMinForRtg0).toBe(0);
  });

  test("handles all tournament types", () => {
    for (const type of ["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"]) {
      const data = buildTournamentData({
        name: "T", type, status: "SETUP", rounds: 1,
        ratedFide: false, ratedNational: false, pointsForBye: 1,
      });
      expect(data.type).toBe(type);
    }
  });

  test("handles all tournament statuses", () => {
    for (const status of ["SETUP", "IN_PROGRESS", "COMPLETED"]) {
      const data = buildTournamentData({
        name: "T", type: "SWISS", status, rounds: 1,
        ratedFide: false, ratedNational: false, pointsForBye: 1,
      });
      expect(data.status).toBe(status);
    }
  });
});

// --- backupSchema edge cases ---

describe("backupSchema edge cases", () => {
  test("rejects non-integer rounds", () => {
    const backup = makeValidBackup();
    (backup.tournament as Record<string, unknown>).rounds = 3.5;
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects non-integer player startingRank", () => {
    const backup = makeValidBackup({
      players: [{ startingRank: 1.5, name: "Alice" }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects non-integer round number", () => {
    const backup = makeValidBackup({
      rounds: [{ roundNumber: 1.5, status: "PAIRED", pairings: [] }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects missing version field", () => {
    const backup = makeValidBackup();
    delete (backup as Record<string, unknown>).version;
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects missing exportedAt field", () => {
    const backup = makeValidBackup();
    delete (backup as Record<string, unknown>).exportedAt;
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("accepts all tournament types", () => {
    for (const type of ["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM", "WAM", "KNOCKOUT", "KNOCKOUT_TEAM"]) {
      const backup = makeValidBackup();
      (backup.tournament as Record<string, unknown>).type = type;
      expect(backupSchema.safeParse(backup).success).toBe(true);
    }
  });

  test("accepts all round statuses", () => {
    for (const status of ["PENDING", "PAIRED", "IN_PROGRESS", "COMPLETED"]) {
      const backup = makeValidBackup({
        rounds: [{ roundNumber: 1, status, pairings: [] }],
      });
      expect(backupSchema.safeParse(backup).success).toBe(true);
    }
  });

  test("accepts pairing with null blackPlayerRank (bye)", () => {
    const backup = makeValidBackup({
      rounds: [{
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [{
          boardNumber: 1,
          whitePlayerRank: 1,
          blackPlayerRank: null,
          result: "BYE",
        }],
      }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(true);
  });

  test("accepts team with multiple members", () => {
    const backup = makeValidBackup({
      teams: [{
        startingRank: 1,
        name: "Team A",
        members: [
          { boardNumber: 1, playerRank: 1 },
          { boardNumber: 2, playerRank: 2 },
        ],
      }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(true);
  });

  test("rejects team member with non-integer boardNumber", () => {
    const backup = makeValidBackup({
      teams: [{
        startingRank: 1,
        name: "Team A",
        members: [{ boardNumber: 1.5, playerRank: 1 }],
      }],
    });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });
});

// --- createAutoBackup ---

describe("createAutoBackup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("returns null when autoBackup is disabled", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { autoBackup: false } as any,
    );

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("tournament-1", "PAIRING_GENERATION");
    expect(result).toBeNull();
    expect(db.tournamentBackup.create).not.toHaveBeenCalled();
  });

  test("returns null when tournament not found (null result)", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(null);

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("nonexistent", "MANUAL");
    expect(result).toBeNull();
  });

  test("returns null when tournament exists but autoBackup is undefined (legacy row)", async () => {
    const { db } = await import("@/lib/db");
    // Simulate a row where autoBackup wasn't set (shouldn't happen with default, but defensive)
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { autoBackup: undefined } as any,
    );

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("tournament-1", "PAIRING_GENERATION");
    expect(result).toBeNull();
  });

  test("catches DB connection errors and returns null without throwing", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockRejectedValueOnce(
      new Error("DB connection failed"),
    );

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("tournament-1", "ROUND_DELETION", 3);
    expect(result).toBeNull();
  });

  test("catches backup creation errors and returns null without throwing", async () => {
    const { db } = await import("@/lib/db");
    // First findUnique: autoBackup check — returns true
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { autoBackup: true } as any,
    );
    // Second findUnique: buildBackupJson tournament fetch — returns null (deleted between calls)
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(null);

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("tournament-1", "PAIRING_GENERATION");
    expect(result).toBeNull();
    expect(db.tournamentBackup.create).not.toHaveBeenCalled();
  });

  test("passes trigger and roundNumber to created backup record", async () => {
    const { db } = await import("@/lib/db");
    // autoBackup check
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { autoBackup: true } as any,
    );
    // buildBackupJson — return minimal tournament with all required includes
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
      name: "Test", type: "SWISS", status: "SETUP", rounds: 7,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD",
      remarks: null, organizer: null, website: null, email: null,
      timeControl: null, director: null, chiefArbiter: null,
      chiefArbiterFideId: null, deputyChiefArbiter: null, arbiters: null,
      federation: null, location: null, boardCount: 1, dateFrom: null,
      dateTo: null, cutoffDate: null, ageGroups: null, ratingMinForRtg0: 1000,
      sortingDisplay: "NATIONAL_RATING", colorForHome: "WHITE",
      allBoardsSameColor: false, pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      matchPointsForBye: 0, replays: 1, rrSortOrder: "rank", rrMode: "standard",
      sortStartRankAuto: true, checkBoardOrder: true, manualPairingAlways: false,
      enterResultsExcluded: false, accelerationType: "NONE", initialColor: "AUTO",
      clubProtection: false, prizeCurrency: "EUR", prizeSplitMethod: "HORT",
      players: [], teams: [], roundsList: [], tiebreakConfigs: [],
      categoryConfigs: [], roundSchedules: [], reportLayouts: [],
      forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(db.tournamentBackup.create).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: "backup-123" } as any,
    );

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("tournament-1", "ROUND_DELETION", 5);

    expect(result).toBe("backup-123");
    expect(db.tournamentBackup.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tournamentId: "tournament-1",
        trigger: "ROUND_DELETION",
        roundNumber: 5,
      }),
    });
  });

  test("passes undefined roundNumber when not provided", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { autoBackup: true } as any,
    );
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
      name: "T", type: "SWISS", status: "SETUP", rounds: 1,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD",
      remarks: null, organizer: null, website: null, email: null,
      timeControl: null, director: null, chiefArbiter: null,
      chiefArbiterFideId: null, deputyChiefArbiter: null, arbiters: null,
      federation: null, location: null, boardCount: 1, dateFrom: null,
      dateTo: null, cutoffDate: null, ageGroups: null, ratingMinForRtg0: 1000,
      sortingDisplay: "NATIONAL_RATING", colorForHome: "WHITE",
      allBoardsSameColor: false, pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      matchPointsForBye: 0, replays: 1, rrSortOrder: "rank", rrMode: "standard",
      sortStartRankAuto: true, checkBoardOrder: true, manualPairingAlways: false,
      enterResultsExcluded: false, accelerationType: "NONE", initialColor: "AUTO",
      clubProtection: false, prizeCurrency: "EUR", prizeSplitMethod: "HORT",
      players: [], teams: [], roundsList: [], tiebreakConfigs: [],
      categoryConfigs: [], roundSchedules: [], reportLayouts: [],
      forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    vi.mocked(db.tournamentBackup.create).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { id: "backup-456" } as any,
    );

    const { createAutoBackup } = await import("../backup");
    const result = await createAutoBackup("tournament-1", "BULK_PLAYER_IMPORT");

    expect(result).toBe("backup-456");
    expect(db.tournamentBackup.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tournamentId: "tournament-1",
        trigger: "BULK_PLAYER_IMPORT",
        roundNumber: undefined,
      }),
    });
  });
});

// --- buildBackupJson output validates against backupSchema ---

describe("buildBackupJson schema roundtrip", () => {
  test("output of buildBackupJson passes backupSchema validation", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
       
      name: "Roundtrip Test", type: "SWISS", status: "IN_PROGRESS", rounds: 5,
      ratedFide: true, ratedNational: false, pointsForBye: 0.5,
      timeControlType: "RAPID",
      remarks: "A test", organizer: "Club", website: null, email: null,
      timeControl: "90+30", director: "Dir", chiefArbiter: "Arb",
      chiefArbiterFideId: "12345", deputyChiefArbiter: null, arbiters: null,
      federation: "GER", location: "Berlin", boardCount: 4,
      dateFrom: new Date("2026-04-01"), dateTo: new Date("2026-04-03"),
      cutoffDate: null, ageGroups: null, ratingMinForRtg0: 1200,
      sortingDisplay: "INTERNATIONAL_RATING", colorForHome: "BLACK",
      allBoardsSameColor: true, pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      matchPointsForBye: 2, replays: 2, rrSortOrder: "rating", rrMode: "manual",
      sortStartRankAuto: false, checkBoardOrder: false, manualPairingAlways: true,
      enterResultsExcluded: true, accelerationType: "BAKU", initialColor: "WHITE",
      clubProtection: true, prizeCurrency: "USD", prizeSplitMethod: "EQUAL_SPLIT",
      koBracketFormat: null, koGamesPerMatch: 1, koSeedingMethod: null, koThirdPlaceMatch: false,
      players: [
        { id: "p1", startingRank: 1, name: "Alice", title: "WGM",
          ratingNational: 2100, ratingInternational: 2050, fideId: "111",
          nationalId: "N1", birthDate: new Date("2000-01-01"), federation: "GER",
          sex: "F", club: "SC Berlin", clubNumber: 42, kFactor: 20,
          group: "A", type: "standard", boardNumberPair: 1, rankCorrection: null,
          pointsAdd: null, active: true },
        { id: "p2", startingRank: 2, name: "Bob", title: null,
          ratingNational: 1800, ratingInternational: 0, fideId: null,
          nationalId: null, birthDate: null, federation: null,
          sex: "M", club: null, clubNumber: null, kFactor: null,
          group: null, type: null, boardNumberPair: null, rankCorrection: null,
          pointsAdd: null, active: true },
      ],
      teams: [],
      roundsList: [
        {
          roundNumber: 1, status: "COMPLETED", koBracketType: null, koRoundIndex: null,
          pairings: [
            { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2",
              result: "WHITE_WIN", isManual: false, koBracketSlot: null, koMatchNumber: null },
          ],
          teamPairings: [],
        },
        {
          roundNumber: 2, status: "PAIRED", koBracketType: null, koRoundIndex: null,
          pairings: [
            { boardNumber: 1, whitePlayerId: "p2", blackPlayerId: null,
              result: "BYE", isManual: false, koBracketSlot: null, koMatchNumber: null },
          ],
          teamPairings: [],
        },
      ],
      tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ", priority: 1, parameters: null }],
      categoryConfigs: [{ type: "AGE", name: "U18", maxValue: 18, priority: 1 }],
      roundSchedules: [{ roundNumber: 1, dateTime: new Date("2026-04-01T09:00:00Z") }],
      reportLayouts: [{ name: "Default", reportType: "standings", isDefault: true,
        columns: [{ key: "rank" }], fontSize: 12, fontFamily: "sans-serif", linesPerPage: 40 }],
      forbiddenPairs: [{ player1Id: "p1", player2Id: "p2" }],
      prizeConfigs: [{ place: 1, amount: 100 }],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("tournament-1");

    expect(backup).not.toBeNull();
    const parsed = backupSchema.safeParse(backup);
    expect(parsed.success, `Schema validation failed: ${JSON.stringify(parsed.error?.flatten())}`).toBe(true);
  });

  test("returns null for nonexistent tournament", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(null);

    const { buildBackupJson } = await import("../backup");
    const result = await buildBackupJson("nonexistent");
    expect(result).toBeNull();
  });

  test("handles tournament with empty collections", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
       
      name: "Empty", type: "SWISS", status: "SETUP", rounds: 7,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD",
      remarks: null, organizer: null, website: null, email: null,
      timeControl: null, director: null, chiefArbiter: null,
      chiefArbiterFideId: null, deputyChiefArbiter: null, arbiters: null,
      federation: null, location: null, boardCount: 1, dateFrom: null,
      dateTo: null, cutoffDate: null, ageGroups: null, ratingMinForRtg0: 1000,
      sortingDisplay: "NATIONAL_RATING", colorForHome: "WHITE",
      allBoardsSameColor: false, pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      matchPointsForBye: 0, replays: 1, rrSortOrder: "rank", rrMode: "standard",
      sortStartRankAuto: true, checkBoardOrder: true, manualPairingAlways: false,
      enterResultsExcluded: false, accelerationType: "NONE", initialColor: "AUTO",
      clubProtection: false, prizeCurrency: "EUR", prizeSplitMethod: "HORT",
      koBracketFormat: null, koGamesPerMatch: 1, koSeedingMethod: null, koThirdPlaceMatch: false,
      players: [], teams: [], roundsList: [], tiebreakConfigs: [],
      categoryConfigs: [], roundSchedules: [], reportLayouts: [],
      forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("tournament-1");

    expect(backup).not.toBeNull();
    expect(backup!.players).toEqual([]);
    expect(backup!.teams).toEqual([]);
    expect(backup!.rounds).toEqual([]);
    const parsed = backupSchema.safeParse(backup);
    expect(parsed.success).toBe(true);
  });

  test("maps bye pairing with null blackPlayerRank", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
       
      name: "Bye Test", type: "SWISS", status: "IN_PROGRESS", rounds: 3,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD",
      remarks: null, organizer: null, website: null, email: null,
      timeControl: null, director: null, chiefArbiter: null,
      chiefArbiterFideId: null, deputyChiefArbiter: null, arbiters: null,
      federation: null, location: null, boardCount: 1, dateFrom: null,
      dateTo: null, cutoffDate: null, ageGroups: null, ratingMinForRtg0: 1000,
      sortingDisplay: "NATIONAL_RATING", colorForHome: "WHITE",
      allBoardsSameColor: false, pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      matchPointsForBye: 0, replays: 1, rrSortOrder: "rank", rrMode: "standard",
      sortStartRankAuto: true, checkBoardOrder: true, manualPairingAlways: false,
      enterResultsExcluded: false, accelerationType: "NONE", initialColor: "AUTO",
      clubProtection: false, prizeCurrency: "EUR", prizeSplitMethod: "HORT",
      koBracketFormat: null, koGamesPerMatch: 1, koSeedingMethod: null, koThirdPlaceMatch: false,
      players: [
        { id: "p1", startingRank: 1, name: "Solo", title: null,
          ratingNational: 1500, ratingInternational: 0, fideId: null,
          nationalId: null, birthDate: null, federation: null,
          sex: null, club: null, clubNumber: null, kFactor: null,
          group: null, type: null, boardNumberPair: null, rankCorrection: null,
          pointsAdd: null, active: true },
      ],
      teams: [],
      roundsList: [{
        roundNumber: 1, status: "COMPLETED", koBracketType: null, koRoundIndex: null,
        pairings: [{
          boardNumber: 1, whitePlayerId: "p1", blackPlayerId: null,
          result: "BYE", isManual: false, koBracketSlot: null, koMatchNumber: null,
        }],
        teamPairings: [],
      }],
      tiebreakConfigs: [], categoryConfigs: [], roundSchedules: [],
      reportLayouts: [], forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("tournament-1");

    expect(backup!.rounds[0].pairings[0].blackPlayerRank).toBeNull();
    expect(backup!.rounds[0].pairings[0].whitePlayerRank).toBe(1);
  });
});

// ─── Knockout backup/restore ──────────────────────────────────

describe("backup schema accepts KNOCKOUT types", () => {
  test("accepts KNOCKOUT tournament type", () => {
    const data = {
      version: "1.0", exportedAt: new Date().toISOString(),
      tournament: { name: "KO", type: "KNOCKOUT", status: "IN_PROGRESS", rounds: 3, timeControlType: "RAPID", ratedFide: false, ratedNational: false, pointsForBye: 0 },
      players: [{ startingRank: 1, name: "A" }],
    };
    expect(backupSchema.safeParse(data).success).toBe(true);
  });

  test("accepts KNOCKOUT_TEAM tournament type", () => {
    const data = {
      version: "1.0", exportedAt: new Date().toISOString(),
      tournament: { name: "KO Team", type: "KNOCKOUT_TEAM", status: "SETUP", rounds: 2, timeControlType: "STANDARD", ratedFide: false, ratedNational: false, pointsForBye: 0 },
      players: [],
    };
    expect(backupSchema.safeParse(data).success).toBe(true);
  });
});

describe("buildTournamentData preserves KO fields", () => {
  test("maps KO config fields", () => {
    const data = buildTournamentData({
      name: "KO", type: "KNOCKOUT", status: "IN_PROGRESS", rounds: 3,
      ratedFide: false, ratedNational: false, pointsForBye: 0,
      timeControlType: "RAPID",
      koBracketFormat: "SINGLE_ELIMINATION",
      koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: true,
    });
    expect(data.koBracketFormat).toBe("SINGLE_ELIMINATION");
    expect(data.koGamesPerMatch).toBe(2);
    expect(data.koSeedingMethod).toBe("BY_RATING");
    expect(data.koThirdPlaceMatch).toBe(true);
  });

  test("defaults KO fields when missing", () => {
    const data = buildTournamentData({
      name: "Swiss", type: "SWISS", status: "SETUP", rounds: 7,
      ratedFide: false, ratedNational: false, pointsForBye: 1,
      timeControlType: "STANDARD",
    });
    expect(data.koBracketFormat).toBeNull();
    expect(data.koGamesPerMatch).toBe(1);
    expect(data.koSeedingMethod).toBeNull();
    expect(data.koThirdPlaceMatch).toBe(false);
  });
});

describe("buildBackupJson exports KO fields", () => {
  test("includes KO tournament config in export", async () => {
    const { db } = await import("@/lib/db");
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce({
      name: "KO Test", type: "KNOCKOUT", status: "IN_PROGRESS", rounds: 3,
      ratedFide: false, ratedNational: false, pointsForBye: 0,
      timeControlType: "RAPID",
      remarks: null, organizer: null, website: null, email: null,
      timeControl: "15+10", director: null, chiefArbiter: null,
      chiefArbiterFideId: null, deputyChiefArbiter: null, arbiters: null,
      federation: null, location: null, boardCount: 1, dateFrom: null,
      dateTo: null, cutoffDate: null, ageGroups: null, ratingMinForRtg0: 1000,
      sortingDisplay: "NATIONAL_RATING", colorForHome: "WHITE",
      allBoardsSameColor: false, pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
      matchPointsForBye: 0, replays: 1, rrSortOrder: "rank", rrMode: "standard",
      sortStartRankAuto: true, checkBoardOrder: true, manualPairingAlways: false,
      enterResultsExcluded: false, accelerationType: "NONE", initialColor: "AUTO",
      clubProtection: false, prizeCurrency: "EUR", prizeSplitMethod: "HORT",
      koBracketFormat: "SINGLE_ELIMINATION", koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING", koThirdPlaceMatch: true,
      players: [
        { id: "p1", startingRank: 1, name: "A", title: null,
          ratingNational: 2000, ratingInternational: 0, fideId: null,
          nationalId: null, birthDate: null, federation: null,
          sex: null, club: null, clubNumber: null, kFactor: null,
          group: null, type: null, boardNumberPair: null, rankCorrection: null,
          pointsAdd: null, active: true },
        { id: "p2", startingRank: 2, name: "B", title: null,
          ratingNational: 1800, ratingInternational: 0, fideId: null,
          nationalId: null, birthDate: null, federation: null,
          sex: null, club: null, clubNumber: null, kFactor: null,
          group: null, type: null, boardNumberPair: null, rankCorrection: null,
          pointsAdd: null, active: true },
      ],
      teams: [],
      roundsList: [{
        roundNumber: 1, status: "COMPLETED", koBracketType: "WINNER", koRoundIndex: 0,
        pairings: [{
          boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p2",
          result: "WHITE_WIN", isManual: false, koBracketSlot: 1, koMatchNumber: 1,
        }],
        teamPairings: [],
      }],
      tiebreakConfigs: [], categoryConfigs: [], roundSchedules: [],
      reportLayouts: [], forbiddenPairs: [], prizeConfigs: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const { buildBackupJson } = await import("../backup");
    const backup = await buildBackupJson("ko-1");

    expect(backup).not.toBeNull();
    // Tournament KO config
    expect(backup!.tournament.koBracketFormat).toBe("SINGLE_ELIMINATION");
    expect(backup!.tournament.koGamesPerMatch).toBe(2);
    expect(backup!.tournament.koSeedingMethod).toBe("BY_RATING");
    expect(backup!.tournament.koThirdPlaceMatch).toBe(true);
    // Round KO fields
    expect(backup!.rounds[0].koBracketType).toBe("WINNER");
    expect(backup!.rounds[0].koRoundIndex).toBe(0);
    // Pairing KO fields
    expect(backup!.rounds[0].pairings[0].koBracketSlot).toBe(1);
    expect(backup!.rounds[0].pairings[0].koMatchNumber).toBe(1);
    // Schema validation
    const parsed = backupSchema.safeParse(backup);
    expect(parsed.success, `Schema validation failed: ${JSON.stringify(parsed.error?.flatten())}`).toBe(true);
  });
});
