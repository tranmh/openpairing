/**
 * Whose backup is restored where (altbach-day FINDING-26): the tournament's
 * own backup restores at once; another tournament's is the explained,
 * overridable RESTORE_OTHER_TOURNAMENT naming both.
 */
import { describe, expect, test } from "vitest";
import { backupSourceId, isOwnBackup, restoreOtherTournamentBlock } from "../backup-target";

const TARGET = { id: "t1", name: "WJPT U10", type: "SWISS", dateFrom: new Date("2026-04-11T00:00:00.000Z"), players: 21, rounds: 3 };

describe("isOwnBackup", () => {
  test.each([
    ["names this tournament", { id: "t1", name: "Renamed", type: "WAM" }, false, true],
    ["names another tournament", { id: "t2", name: "WJPT U10", type: "SWISS" }, false, false],
    ["names another tournament, stored here", { id: "t2", name: "WJPT U10", type: "SWISS" }, true, false],
    // Decision D7-2: name and type alone are no proof; the start date must match too.
    ["older, uploaded, same type and name, no start date", { name: "WJPT U10", type: "SWISS" }, false, false],
    ["older, uploaded, same type, name and start date", { name: "WJPT U10", type: "SWISS", dateFrom: "2026-04-11T00:00:00.000Z" }, false, true],
    ["older, uploaded, other name", { name: "WJPT U12", type: "SWISS" }, false, false],
    ["older, uploaded, other type", { name: "WJPT U10", type: "WAM" }, false, false],
    ["older, stored here", { name: "Anything", type: "WAM" }, true, true],
    ["empty id counts as none", { id: "", name: "WJPT U10", type: "SWISS", dateFrom: "2026-04-11T00:00:00.000Z" }, false, true],
  ])("%s", (_l, backup, stored, own) => {
    expect(isOwnBackup(TARGET, backup, { stored })).toBe(own);
  });

  test("backupSourceId", () => {
    expect(backupSourceId({ id: "x" })).toBe("x");
    expect(backupSourceId({})).toBeNull();
    expect(backupSourceId({ id: 5 })).toBeNull();
  });
});

describe("restoreOtherTournamentBlock", () => {
  test("own backup: no block", () => {
    expect(restoreOtherTournamentBlock(TARGET, { tournament: { id: "t1" } }, { stored: false })).toBeNull();
  });

  test("another tournament's: names both tournaments", () => {
    const block = restoreOtherTournamentBlock(
      TARGET,
      { tournament: { id: "t2", name: "Other", type: "WAM" }, players: [{}, {}], rounds: [{}] },
      { stored: false },
    );
    expect(block).toEqual({
      code: "RESTORE_OTHER_TOURNAMENT",
      error: { ns: "tournamentApi", key: "restoreOtherTournament" },
      params: {
        name: "WJPT U10",
        type: "SWISS",
        players: 21,
        rounds: 3,
        backupName: "Other",
        backupType: "WAM",
        backupPlayers: 2,
        backupRounds: 1,
      },
    });
  });
});
