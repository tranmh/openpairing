/**
 * The pure parts of the Phase 4 review fixes (docs/plans/team-leagues.md,
 * "Phase 4 review fixes"): the "awaiting lineups" predicate (M1), the
 * duplicate rule that cannot be switched off (m1), the guest quota counting
 * players (P19), the minimal squad snapshot (M2), the restored lineup rules
 * (m10) and the squad-entry delete as a destructive token route (m10).
 */
import { matchAwaitsLineups } from "@/lib/league/match-decided";
import { awaitingMatchNames } from "@/lib/league/awaiting-lineups";
import {
  NO_CROSS_TEAM_FACTS,
  SWITCHABLE_LINEUP_RULES,
  checkLineupSide,
  lineupRuleSettings,
  ruleApplies,
  type LineupSeat,
  type SquadFacts,
} from "@/lib/league/lineup-rules";
import { backupSquadSnapshot, readSquadSnapshot, type SquadListEntry } from "@/lib/league/lineup-entries";
import { divisionLineupRulesSchema, normalizeLineupRulesText } from "@/lib/validations/lineup-rules";
import { lineupSubmitSchema } from "@/lib/validations/lineup";
import { isDestructiveApiRoute } from "@/lib/api-token/scope";

describe("M1: a league match awaiting its lineups", () => {
  test("only in a lineup division, only a match (not a bye) without boards", () => {
    expect(matchAwaitsLineups({ awayTeamId: "b", boardPairings: [] }, true)).toBe(true);
    expect(matchAwaitsLineups({ awayTeamId: "b", boardPairings: [{}] }, true)).toBe(false);
    expect(matchAwaitsLineups({ awayTeamId: null, boardPairings: [] }, true)).toBe(false);
    expect(matchAwaitsLineups({ awayTeamId: "b", boardPairings: [] }, false)).toBe(false);
  });

  test("the block names the matches", () => {
    expect(awaitingMatchNames([{ id: "1", home: "A", away: "B" }, { id: "2", home: "C", away: "D" }])).toBe("A – B, C – D");
  });
});

describe("m1: one player on two boards", () => {
  test("the duplicate rule is not switchable: a stored `false` is ignored", () => {
    expect(SWITCHABLE_LINEUP_RULES).not.toContain("duplicate");
    const s = lineupRuleSettings(JSON.stringify({ rules: { duplicate: false } }));
    expect(ruleApplies(s, "duplicate")).toBe(true);
    expect(divisionLineupRulesSchema.parse({ rules: { duplicate: false, boardOrder: false } }).rules).toEqual({ boardOrder: false });
  });

  test("the submission refuses the same entry or player twice", () => {
    expect(lineupSubmitSchema.safeParse({ entries: [{ board: 1, squadEntryId: "e" }, { board: 2, squadEntryId: "e" }] }).success).toBe(false);
    expect(lineupSubmitSchema.safeParse({ entries: [{ board: 1, playerId: "p" }, { board: 2, playerId: "p" }] }).success).toBe(false);
    expect(lineupSubmitSchema.safeParse({ entries: [{ board: 1, squadEntryId: "e" }, { board: 2, playerId: "p" }] }).success).toBe(true);
  });
});

describe("P19: the guest quota counts guest players, not seats", () => {
  const guest: SquadFacts = { entryId: "g", rank: 1, teamNumber: 1, reserveTeamNumber: null, reserveRank: null, isGuest: true, status: "APPROVED", validFrom: null, validUntil: null };
  const seat = (board: number): LineupSeat => ({ board, person: "g", squad: guest });
  test("a guest on two boards is one guest (the duplicate rule names the second board)", () => {
    const settings = lineupRuleSettings(JSON.stringify({ guestsPerMatch: 1, lockInAppearances: null }));
    const v = checkLineupSide({ side: "home", teamNumber: 1, squad: [guest], seats: [seat(1), seat(2)] }, { boardCount: 2, matchDate: null }, settings, NO_CROSS_TEAM_FACTS);
    expect(v.map((x) => x.rule)).toContain("duplicate");
    expect(v.map((x) => x.rule)).not.toContain("guestQuota");
  });
});

describe("M2: the squad snapshot a backup carries", () => {
  const entry: SquadListEntry = {
    id: "e1", rank: 1, name: "A1", teamNumber: 1, reserveTeamNumber: null, reserveRank: null, isGuest: false, status: "APPROVED", validFrom: null, validUntil: null,
    ratingNational: 1800, ratingInternational: 0, title: null, fideId: "123", nationalId: "N1", pkz: "P1", dwzIndex: 7,
    birthDate: "1990-05-01", federation: "GER", sex: "M", email: "a1@club.test",
  };
  test("an older full snapshot is trimmed to the facts and the identity keys", () => {
    const out = backupSquadSnapshot({ version: 1, takenAt: "2026-01-01", season: { guestQuota: 2, lockInAppearances: null }, entries: [entry] })!;
    expect(out.entries[0]).toEqual({ ...entry, birthDate: null, federation: null, sex: null, email: null });
    // The season values of before the WTO port are division rules now: dropped.
    expect(out).not.toHaveProperty("season");
    expect(readSquadSnapshot(out)?.entries[0].fideId).toBe("123");
    expect(backupSquadSnapshot(null)).toBeNull();
    expect(backupSquadSnapshot("garbage")).toBeNull();
  });
});

describe("m10: a division's lineup rules from a backup", () => {
  test("normalised; an invalid value is dropped", () => {
    expect(normalizeLineupRulesText(null)).toBeNull();
    expect(normalizeLineupRulesText("not json")).toBeNull();
    expect(normalizeLineupRulesText(JSON.stringify({ rules: { bogus: true } }))).toBeNull();
    expect(normalizeLineupRulesText(JSON.stringify({ minPlayers: 99 }))).toBeNull();
    expect(normalizeLineupRulesText("{}")).toBeNull();
    expect(normalizeLineupRulesText(JSON.stringify({ forfeitCap: 2, rules: { boardOrder: false, duplicate: false } }))).toBe(
      JSON.stringify({ rules: { boardOrder: false }, forfeitCap: 2 }),
    );
  });
});

describe("m10: deleting a squad entry is a destructive token route", () => {
  test("DELETE /api/league/seasons/:id/squads/:entryId", () => {
    expect(isDestructiveApiRoute("DELETE", "/api/league/seasons/s1/squads/e1")).toBe(true);
    expect(isDestructiveApiRoute("PATCH", "/api/league/seasons/s1/squads/e1")).toBe(false);
  });
});
