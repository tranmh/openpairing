import { describe, test, expect } from "vitest";
import { backupSchema } from "../backup";

/**
 * Structural validation for the backup child collections that used to be
 * `z.array(z.any())` — teamPairings (nested in rounds), tiebreakConfigs,
 * categoryConfigs, roundSchedules, reportLayouts, forbiddenPairs,
 * prizeConfigs. Each of these feeds `create`/`createMany` calls in
 * `restoreTournamentFromBackup` via `as X` casts with no fallback for the
 * fields tested here — a missing one previously reached Prisma unvalidated
 * and either wrote `undefined` (silently coerced) or threw a raw
 * PrismaClientValidationError deep in the restore transaction. These tests
 * pin that a structurally broken payload is now rejected by
 * `backupSchema.safeParse` BEFORE any DB write, with a normal zod issue list.
 *
 * All schemas stay `.passthrough()` + optional-where-defaulted so older/newer
 * backup versions (extra keys, absent optional fields) keep restoring — see
 * the "still restores" tests at the bottom of each block.
 */

function baseBackup(overrides: Record<string, unknown> = {}) {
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
    players: [{ startingRank: 1, name: "Alice" }],
    ...overrides,
  };
}

describe("backupSchema — top-level structural essentials", () => {
  test("rejects players that is a string instead of an array", () => {
    const backup = baseBackup({ players: "not-an-array" });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects players that is an object instead of an array", () => {
    const backup = baseBackup({ players: { startingRank: 1, name: "Alice" } });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects a completely missing tournament block", () => {
    const backup = baseBackup();
    delete (backup as Record<string, unknown>).tournament;
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects tournament being a non-object (string)", () => {
    const backup = baseBackup({ tournament: "oops" });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects teams that is a string instead of an array", () => {
    const backup = baseBackup({ teams: "not-an-array" });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("rejects rounds that is a string instead of an array", () => {
    const backup = baseBackup({ rounds: "not-an-array" });
    expect(backupSchema.safeParse(backup).success).toBe(false);
  });

  test("valid minimal backup still passes and details are absent", () => {
    const result = backupSchema.safeParse(baseBackup());
    expect(result.success).toBe(true);
  });
});

describe("backupSchema — teamPairings (nested in rounds)", () => {
  function withTeamPairings(teamPairings: unknown) {
    return baseBackup({
      rounds: [{ roundNumber: 1, status: "PAIRED", pairings: [], teamPairings }],
    });
  }

  test("accepts a minimal team pairing (homeTeamRank only)", () => {
    const result = backupSchema.safeParse(withTeamPairings([{ homeTeamRank: 1 }]));
    expect(result.success).toBe(true);
  });

  test("accepts a fully-populated team pairing with board pairings", () => {
    const result = backupSchema.safeParse(withTeamPairings([{
      homeTeamRank: 1,
      awayTeamRank: 2,
      homeScore: 2,
      awayScore: 0,
      isForfeit: false,
      koBracketSlot: 1,
      koMatchNumber: 1,
      boardPairings: [
        { boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "WHITE_WIN" },
      ],
    }]));
    expect(result.success).toBe(true);
  });

  test("rejects teamPairings that is a string instead of an array", () => {
    const result = backupSchema.safeParse(withTeamPairings("not-an-array"));
    expect(result.success).toBe(false);
  });

  test("rejects a team pairing missing homeTeamRank", () => {
    const result = backupSchema.safeParse(withTeamPairings([{ awayTeamRank: 2 }]));
    expect(result.success).toBe(false);
  });

  test("rejects a board pairing missing whitePlayerRank", () => {
    const result = backupSchema.safeParse(withTeamPairings([{
      homeTeamRank: 1,
      boardPairings: [{ boardNumber: 1, blackPlayerRank: 2, result: "WHITE_WIN" }],
    }]));
    expect(result.success).toBe(false);
  });

  test("rejects a board pairing missing boardNumber", () => {
    const result = backupSchema.safeParse(withTeamPairings([{
      homeTeamRank: 1,
      boardPairings: [{ whitePlayerRank: 1, blackPlayerRank: 2, result: "WHITE_WIN" }],
    }]));
    expect(result.success).toBe(false);
  });

  test("allows passthrough of unknown extra keys on a team pairing", () => {
    const result = backupSchema.safeParse(withTeamPairings([{
      homeTeamRank: 1, futureField: "xyz",
    }]));
    expect(result.success).toBe(true);
  });

  test("legacy backup with no teamPairings key still restores (optional)", () => {
    const result = backupSchema.safeParse(baseBackup({
      rounds: [{ roundNumber: 1, status: "PAIRED", pairings: [] }],
    }));
    expect(result.success).toBe(true);
  });
});

describe("backupSchema — tiebreakConfigs", () => {
  test("accepts a minimal tiebreak config (no parameters)", () => {
    const result = backupSchema.safeParse(baseBackup({
      tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ", priority: 1 }],
    }));
    expect(result.success).toBe(true);
  });

  test("accepts a tiebreak config with parameters", () => {
    const result = backupSchema.safeParse(baseBackup({
      tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ_CUT1", priority: 2, parameters: { cut: 1 } }],
    }));
    expect(result.success).toBe(true);
  });

  test("rejects tiebreakConfigs that is not an array", () => {
    const result = backupSchema.safeParse(baseBackup({ tiebreakConfigs: { tiebreakType: "BUCHHOLZ", priority: 1 } }));
    expect(result.success).toBe(false);
  });

  test("rejects a tiebreak config missing priority", () => {
    const result = backupSchema.safeParse(baseBackup({
      tiebreakConfigs: [{ tiebreakType: "BUCHHOLZ" }],
    }));
    expect(result.success).toBe(false);
  });

  test("rejects a tiebreak config missing tiebreakType", () => {
    const result = backupSchema.safeParse(baseBackup({
      tiebreakConfigs: [{ priority: 1 }],
    }));
    expect(result.success).toBe(false);
  });
});

describe("backupSchema — categoryConfigs", () => {
  test("accepts a valid category config", () => {
    const result = backupSchema.safeParse(baseBackup({
      categoryConfigs: [{ type: "AGE", name: "U18", maxValue: 18, priority: 1 }],
    }));
    expect(result.success).toBe(true);
  });

  test("rejects categoryConfigs that is not an array", () => {
    const result = backupSchema.safeParse(baseBackup({ categoryConfigs: "oops" }));
    expect(result.success).toBe(false);
  });

  test("rejects a category config missing maxValue", () => {
    const result = backupSchema.safeParse(baseBackup({
      categoryConfigs: [{ type: "AGE", name: "U18", priority: 1 }],
    }));
    expect(result.success).toBe(false);
  });

  test("rejects a category config missing name", () => {
    const result = backupSchema.safeParse(baseBackup({
      categoryConfigs: [{ type: "AGE", maxValue: 18, priority: 1 }],
    }));
    expect(result.success).toBe(false);
  });
});

describe("backupSchema — roundSchedules", () => {
  test("accepts a round schedule with an ISO string dateTime (JSON-sourced)", () => {
    const result = backupSchema.safeParse(baseBackup({
      roundSchedules: [{ roundNumber: 1, dateTime: "2026-04-05T09:00:00.000Z" }],
    }));
    expect(result.success).toBe(true);
  });

  test("accepts a round schedule with a live Date instance (in-process buildBackupJson output)", () => {
    const result = backupSchema.safeParse(baseBackup({
      roundSchedules: [{ roundNumber: 1, dateTime: new Date("2026-04-05T09:00:00.000Z") }],
    }));
    expect(result.success).toBe(true);
  });

  test("rejects roundSchedules that is not an array", () => {
    const result = backupSchema.safeParse(baseBackup({ roundSchedules: "oops" }));
    expect(result.success).toBe(false);
  });

  test("rejects a round schedule missing dateTime", () => {
    const result = backupSchema.safeParse(baseBackup({
      roundSchedules: [{ roundNumber: 1 }],
    }));
    expect(result.success).toBe(false);
  });

  test("rejects a round schedule with a non-integer roundNumber", () => {
    const result = backupSchema.safeParse(baseBackup({
      roundSchedules: [{ roundNumber: 1.5, dateTime: "2026-04-05T09:00:00.000Z" }],
    }));
    expect(result.success).toBe(false);
  });
});

describe("backupSchema — reportLayouts", () => {
  function validLayout(overrides: Record<string, unknown> = {}) {
    return {
      name: "Default", reportType: "standings", isDefault: true,
      columns: [{ key: "rank" }], fontSize: 12, fontFamily: "sans-serif", linesPerPage: 40,
      ...overrides,
    };
  }

  test("accepts a fully-populated report layout", () => {
    const result = backupSchema.safeParse(baseBackup({ reportLayouts: [validLayout()] }));
    expect(result.success).toBe(true);
  });

  test("rejects reportLayouts that is not an array", () => {
    const result = backupSchema.safeParse(baseBackup({ reportLayouts: "oops" }));
    expect(result.success).toBe(false);
  });

  test.each([
    "name", "reportType", "isDefault", "columns", "fontSize", "fontFamily", "linesPerPage",
  ] as const)("rejects a report layout missing %s", (field) => {
    const layout = validLayout() as Record<string, unknown>;
    delete layout[field];
    const result = backupSchema.safeParse(baseBackup({ reportLayouts: [layout] }));
    expect(result.success).toBe(false);
  });
});

describe("backupSchema — forbiddenPairs", () => {
  test("accepts a valid forbidden pair", () => {
    const result = backupSchema.safeParse(baseBackup({
      forbiddenPairs: [{ player1Rank: 1, player2Rank: 2 }],
    }));
    expect(result.success).toBe(true);
  });

  test("rejects forbiddenPairs that is not an array", () => {
    const result = backupSchema.safeParse(baseBackup({ forbiddenPairs: "oops" }));
    expect(result.success).toBe(false);
  });

  test("rejects a forbidden pair missing player2Rank", () => {
    const result = backupSchema.safeParse(baseBackup({
      forbiddenPairs: [{ player1Rank: 1 }],
    }));
    expect(result.success).toBe(false);
  });
});

describe("backupSchema — prizeConfigs", () => {
  test("accepts a valid prize config", () => {
    const result = backupSchema.safeParse(baseBackup({
      prizeConfigs: [{ place: 1, amount: 100 }],
    }));
    expect(result.success).toBe(true);
  });

  test("rejects prizeConfigs that is not an array", () => {
    const result = backupSchema.safeParse(baseBackup({ prizeConfigs: "oops" }));
    expect(result.success).toBe(false);
  });

  test("rejects a prize config missing amount", () => {
    const result = backupSchema.safeParse(baseBackup({
      prizeConfigs: [{ place: 1 }],
    }));
    expect(result.success).toBe(false);
  });
});

describe("backupSchema — team penalties (team leagues Phase 2b, review finding 17)", () => {
  const withPenalty = (penalty: Record<string, unknown>) =>
    baseBackup({
      tournament: { ...baseBackup().tournament, type: "RR_TEAM" },
      teams: [
        {
          name: "A",
          startingRank: 1,
          members: [{ boardNumber: 1, playerRank: 1 }],
          penalties: [{ matchPoints: 2, boardPoints: 0, reason: "No-show", decidedOn: "2026-11-02", fromRound: 3, ...penalty }],
        },
      ],
    });

  test("a deduction restores", () => {
    expect(backupSchema.safeParse(withPenalty({})).success).toBe(true);
  });

  test("a negative deduction (points added) or a round below 1 is refused", () => {
    expect(backupSchema.safeParse(withPenalty({ matchPoints: -2 })).success).toBe(false);
    expect(backupSchema.safeParse(withPenalty({ boardPoints: -1 })).success).toBe(false);
    expect(backupSchema.safeParse(withPenalty({ fromRound: 0 })).success).toBe(false);
  });
});
