/**
 * A bare TEAM_BERLIN of a backup written before format 1.2 (before the league
 * WTO port): the migration `20261221000000_league_wto_defaults` gave stored
 * configs outside league seasons `{ allMatches: true }` (the old "every
 * match" meaning); a restore / import of such a backup must do the same,
 * unless its target is a league division (there the WTO's direct-encounter
 * meaning, § 15 (2), is the intended one).
 */
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { BACKUP_FORMAT_VERSION } from "../backup";
import { isBeforeFormat, legacyTeamBerlinParameters, planBackupRows } from "../backup-write";

const berlin = (parameters: unknown) => ({ tiebreakType: "TEAM_BERLIN", priority: 2, parameters });
const backup = (version: string, configs: unknown[]) => ({
  version,
  tournament: { name: "T", type: "RR_TEAM" },
  tiebreakConfigs: [{ tiebreakType: "MATCH_POINTS", priority: 1, parameters: null }, ...configs],
});
/** [type, parameters] per planned row; Prisma's DbNull (a stored null) read as null. */
const plan = (data: Record<string, unknown>, leagueDivision?: boolean) =>
  planBackupRows("t1", data, { sameTournament: true, existingUserIds: new Set(), leagueDivision }, () => "id").tiebreakConfig.map((r) => [
    r.tiebreakType,
    r.parameters === Prisma.DbNull ? null : r.parameters,
  ]);

describe("isBeforeFormat", () => {
  it("compares major.minor; an unreadable version counts as older", () => {
    expect(isBeforeFormat("1.1", 1, 2)).toBe(true);
    expect(isBeforeFormat("1.2", 1, 2)).toBe(false);
    expect(isBeforeFormat("1.10", 1, 2)).toBe(false);
    expect(isBeforeFormat("2.0", 1, 2)).toBe(false);
    expect(isBeforeFormat("0.9", 1, 2)).toBe(true);
    expect(isBeforeFormat(undefined, 1, 2)).toBe(true);
    expect(isBeforeFormat("x", 1, 2)).toBe(true);
  });
  it("this app writes format 1.2 or later", () => {
    expect(isBeforeFormat(BACKUP_FORMAT_VERSION, 1, 2)).toBe(false);
  });
});

describe("legacyTeamBerlinParameters", () => {
  it("a bare one means every match; an explicit choice stays", () => {
    expect(legacyTeamBerlinParameters(null)).toEqual({ allMatches: true });
    expect(legacyTeamBerlinParameters({})).toEqual({ allMatches: true });
    // Prisma's null sentinel: no parameters, nothing of it copied.
    expect(Object.getOwnPropertySymbols(legacyTeamBerlinParameters(Prisma.DbNull) as object)).toEqual([]);
    expect(legacyTeamBerlinParameters(Prisma.DbNull)).toEqual({ allMatches: true });
    expect(legacyTeamBerlinParameters({ directEncounterOnly: true })).toEqual({ directEncounterOnly: true });
    expect(legacyTeamBerlinParameters({ allMatches: false })).toEqual({ allMatches: false });
  });
});

describe("planBackupRows: TEAM_BERLIN of an older backup", () => {
  it("outside a league division: the old meaning (every match)", () => {
    expect(plan(backup("1.1", [berlin(null)]))).toEqual([
      ["MATCH_POINTS", null],
      ["TEAM_BERLIN", { allMatches: true }],
    ]);
    // The import (no target read): not a division.
    expect(plan(backup("1.0", [berlin({})]), undefined)[1]).toEqual(["TEAM_BERLIN", { allMatches: true }]);
  });
  it("into a league division, or from a backup of format 1.2: as written", () => {
    expect(plan(backup("1.1", [berlin(null)]), true)[1]).toEqual(["TEAM_BERLIN", null]);
    expect(plan(backup("1.2", [berlin(null)]))[1]).toEqual(["TEAM_BERLIN", null]);
  });
});
