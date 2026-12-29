/**
 * Backups and the prize settings of D6.2 / D6.3: `Tournament.prizeDoublePrizes`,
 * `Tournament.prizeRounding` and `CategoryConfig.prizeAmounts` travel with a
 * backup; a backup taken before them restores with today's behaviour
 * (NONE — nothing to act on without category prizes —, CENT, no category prize).
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: { tournament: { findUnique: vi.fn() } } }));

import { buildTournamentData } from "../backup";
import { CATEGORY_CONFIG_BACKUP_FIELDS, exportColumns } from "../backup-fields";
import { planBackupRows } from "../backup-write";
import { backupSchema } from "../validations/backup";

const BASE = { name: "Open", type: "SWISS", status: "COMPLETED", timeControlType: "STANDARD", rounds: 5, ratedFide: false, ratedNational: false, pointsForBye: 1 };
const backup = (tournament: Record<string, unknown>, categoryConfigs: Record<string, unknown>[]) => ({
  version: "1.0",
  exportedAt: "2026-12-01T00:00:00.000Z",
  tournament: { ...BASE, ...tournament },
  players: [],
  rounds: [],
  categoryConfigs,
});
const plan = (data: Record<string, unknown>) => {
  let n = 0;
  return planBackupRows("NEW", data, { sameTournament: true, existingUserIds: new Set() }, () => `id${++n}`);
};
const CATEGORY = { type: "RATING", name: "Frauen", maxValue: 9999, minValue: null, priority: 0, genderFilter: "F" };

describe("an old backup (before D6.2 / D6.3)", () => {
  const old = backup({}, [CATEGORY]);

  test("is valid", () => {
    expect(backupSchema.safeParse(old).success).toBe(true);
  });

  test("restores as NONE / CENT", () => {
    expect(buildTournamentData(old.tournament)).toMatchObject({ prizeDoublePrizes: "NONE", prizeRounding: "CENT" });
  });

  test("its categories have no prizes (the key is left out: the column default, an empty list)", () => {
    const rows = plan(old).categoryConfig;
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("prizeAmounts");
    expect(rows[0]).toMatchObject({ name: "Frauen", genderFilter: "F", tournamentId: "NEW" });
  });
});

describe("a new backup round-trips", () => {
  test.each([
    ["NONE", "CENT"],
    ["NONE", "WHOLE"],
    ["ALLOWED", "CENT"],
    ["ALLOWED", "WHOLE"],
  ])("settings %s / %s", (prizeDoublePrizes, prizeRounding) => {
    const data = backup({ prizeDoublePrizes, prizeRounding, prizeSplitMethod: "EQUAL_SPLIT" }, []);
    expect(backupSchema.safeParse(data).success).toBe(true);
    expect(buildTournamentData(data.tournament)).toMatchObject({ prizeDoublePrizes, prizeRounding, prizeSplitMethod: "EQUAL_SPLIT" });
  });

  test.each([[[100, 50]], [[0]], [[33.33, 33.33, 10]], [[]]])("category prizes %j: exported and restored as they are", (prizeAmounts) => {
    const stored = { id: "c1", tournamentId: "t1", ...CATEGORY, prizeAmounts };
    const exported = exportColumns(stored, CATEGORY_CONFIG_BACKUP_FIELDS);
    expect(exported).toMatchObject({ prizeAmounts });
    expect(exported).not.toHaveProperty("id");
    const data = backup({}, [exported]);
    expect(backupSchema.safeParse(data).success).toBe(true);
    expect(plan(data).categoryConfig[0]).toMatchObject({ ...CATEGORY, prizeAmounts, tournamentId: "NEW" });
  });

  test("a null list in the file (a row stored before the column had a value) restores as no prize", () => {
    const data = backup({}, [{ ...CATEGORY, prizeAmounts: null }]);
    expect(backupSchema.safeParse(data).success).toBe(true);
    expect(plan(data).categoryConfig[0].prizeAmounts).toEqual([]);
  });
});

describe("a backup the restore refuses", () => {
  test.each([
    ["an unknown double-prize rule", { prizeDoublePrizes: "SOMETIMES" }, []],
    ["an unknown rounding", { prizeRounding: "HALF" }, []],
    ["a negative category prize", {}, [{ ...CATEGORY, prizeAmounts: [-5] }]],
    ["a category prize that is no number", {}, [{ ...CATEGORY, prizeAmounts: ["100"] }]],
  ])("%s", (_t, tournament, categories) => {
    expect(backupSchema.safeParse(backup(tournament, categories)).success).toBe(false);
  });
});
