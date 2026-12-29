import { describe, expect, it } from "vitest";
import { TOURNAMENT_TYPES, isKnockoutSystem } from "@/lib/tournament-types";
import {
  changesOnlineSettings,
  checkSettingsLocks,
  checkSettingsStructure,
  checkTestCopySettings,
  isChess960SettingsLocked,
  isKoBracketShapeLocked,
  isOnlineSettingsLocked,
  onlineSettingsLockedBlock,
  isTestCopyVisibilityLocked,
  lowersRounds,
  type SettingsLockCurrent,
  type SettingsLockNext,
} from "../settings-locks";

const TEST_COPY_BLOCK = { code: "TEST_COPY_NOT_PUBLIC", error: { ns: "tournamentApi", key: "testCopyNotPublic" } };
const KO_BLOCK = { code: "KO_BRACKET_LOCKED", error: { ns: "tournamentApi", key: "knockoutConfigLockedAfterRound1" } };
const CHESS960_BLOCK = { code: "CHESS960_LOCKED", error: { ns: "tournamentApi", key: "chess960ConfigLockedAfterRound1" } };

const current = (over: Partial<SettingsLockCurrent> = {}): SettingsLockCurrent => ({
  type: "SWISS",
  rounds: 7,
  isTestCopy: false,
  eventId: null,
  koGamesPerMatch: 2,
  koBracketFormat: "SINGLE_ELIMINATION",
  koSeedingMethod: "BY_RATING",
  chess960: false,
  chess960Mode: "ROUND",
  chess960Sp: null,
  onlinePlay: true,
  onlineBaseMinutes: 15,
  onlineIncrementSeconds: 10,
  ...over,
} as SettingsLockCurrent);

/** The validated request names no lock field unless a case sets it. */
const next = (over: Partial<SettingsLockNext> = {}): SettingsLockNext => ({
  type: "SWISS",
  rounds: 7,
  ...over,
} as SettingsLockNext);

describe("form predicates", () => {
  it.each([true, false])("rounds %s → KO bracket and Chess960 locked alike", (hasRounds) => {
    expect(isKoBracketShapeLocked(hasRounds)).toBe(hasRounds);
    expect(isChess960SettingsLocked(hasRounds)).toBe(hasRounds);
  });

  it.each([true, false])("test copy %s → visibility locked %s", (isTestCopy) => {
    expect(isTestCopyVisibilityLocked(isTestCopy)).toBe(isTestCopy);
  });
});

describe("checkTestCopySettings", () => {
  it.each([
    ["a real tournament: anything goes", false, { visibility: "PUBLISHED", eventId: "e2" }, true, { forceDraft: false, block: null }],
    ["no visibility sent: forced to DRAFT", true, {}, false, { forceDraft: true, block: null }],
    ["DRAFT sent", true, { visibility: "DRAFT" }, true, { forceDraft: false, block: null }],
    ["PUBLISHED sent", true, { visibility: "PUBLISHED" }, true, { forceDraft: false, block: TEST_COPY_BLOCK }],
    ["the same event", true, { visibility: "DRAFT", eventId: "e1" }, true, { forceDraft: false, block: null }],
    ["no event", true, { visibility: "DRAFT", eventId: null }, true, { forceDraft: false, block: null }],
    ["another event", true, { visibility: "DRAFT", eventId: "e2" }, true, { forceDraft: false, block: TEST_COPY_BLOCK }],
    ["another event, visibility forced", true, { eventId: "e2" }, false, { forceDraft: true, block: TEST_COPY_BLOCK }],
  ] as const)("%s", (_label, isTestCopy, data, visibilitySent, expected) => {
    expect(checkTestCopySettings({ isTestCopy, eventId: "e1" }, data, visibilitySent)).toEqual(expected);
  });
});

describe("checkSettingsStructure", () => {
  it.each(TOURNAMENT_TYPES)("a type change of %s is refused (convertType does that)", (type) => {
    const other = type === "SWISS" ? "ROUND_ROBIN" : "SWISS";
    expect(checkSettingsStructure(current({ type }), next({ type: other }), { latestRoundNumber: null })).toEqual({
      code: "typeChangeUseConvert",
    });
    expect(checkSettingsStructure(current({ type }), next({ type }), { latestRoundNumber: null })).toBeNull();
  });

  it.each([
    ["raised", 9, 5, null],
    ["unchanged", 7, 5, null],
    ["lowered, no round", 3, null, null],
    ["lowered to the latest round", 5, 5, null],
    [
      "lowered below the latest round",
      4,
      5,
      {
        block: {
          code: "ROUNDS_BELOW_EXISTING",
          error: { ns: "tournamentApi", key: "cannotShrinkRoundsBelowExisting" },
          params: { rounds: 4, latest: 5 },
        },
      },
    ],
  ] as const)("rounds %s", (_label, rounds, latestRoundNumber, expected) => {
    expect(checkSettingsStructure(current({ rounds: 7 }), next({ rounds }), { latestRoundNumber })).toEqual(expected);
  });

  it("lowersRounds: only a smaller round count", () => {
    expect(lowersRounds({ rounds: 7 }, { rounds: 6 })).toBe(true);
    expect(lowersRounds({ rounds: 7 }, { rounds: 7 })).toBe(false);
    expect(lowersRounds({ rounds: 7 }, { rounds: 8 })).toBe(false);
  });
});

describe("checkSettingsLocks", () => {
  const withRounds = { roundCount: 1 };
  const noRounds = { roundCount: 0 };

  describe("knockout bracket shape", () => {
    it.each(TOURNAMENT_TYPES)("%s: a changed koGamesPerMatch", (type) => {
      const blocked = checkSettingsLocks(current({ type }), next({ type, koGamesPerMatch: 4 }), withRounds);
      expect(blocked).toEqual(isKnockoutSystem(type) ? KO_BLOCK : null);
    });

    it.each([
      ["koGamesPerMatch", { koGamesPerMatch: 1 }],
      ["koBracketFormat", { koBracketFormat: "DOUBLE_ELIMINATION" }],
      ["koSeedingMethod", { koSeedingMethod: "RANDOM" }],
    ] as const)("a changed %s with a round is locked, without rounds free", (_field, change) => {
      const cur = current({ type: "KNOCKOUT" });
      expect(checkSettingsLocks(cur, next({ type: "KNOCKOUT", ...change }), withRounds)).toEqual(KO_BLOCK);
      expect(checkSettingsLocks(cur, next({ type: "KNOCKOUT", ...change }), noRounds)).toBeNull();
    });

    it("the stored values again or omitted fields are no change", () => {
      const cur = current({ type: "KNOCKOUT_TEAM" });
      const same = { koGamesPerMatch: 2, koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" } as const;
      expect(checkSettingsLocks(cur, next({ type: "KNOCKOUT_TEAM", ...same }), withRounds)).toBeNull();
      expect(checkSettingsLocks(cur, next({ type: "KNOCKOUT_TEAM" }), withRounds)).toBeNull();
    });
  });

  describe("Chess960", () => {
    it.each(TOURNAMENT_TYPES)("%s: a Chess960 change with a round is locked", (type) => {
      expect(checkSettingsLocks(current({ type }), next({ type, chess960: true }), withRounds)).toEqual(CHESS960_BLOCK);
    });

    it.each([
      ["the flag", { chess960: true }, CHESS960_BLOCK],
      ["the mode", { chess960Mode: "GAME" }, CHESS960_BLOCK],
      ["a preset position", { chess960Sp: 518 }, CHESS960_BLOCK],
      ["the stored flag", { chess960: false }, null],
      ["the stored mode", { chess960Mode: "ROUND" }, null],
      ["a null position (stored null)", { chess960Sp: null }, null],
    ] as const)("%s", (_label, change, expected) => {
      expect(checkSettingsLocks(current(), next(change), withRounds)).toEqual(expected);
      expect(checkSettingsLocks(current(), next(change), noRounds)).toBeNull();
    });

    it("an omitted position is no change; a cleared stored position is", () => {
      const cur = current({ chess960: true, chess960Mode: "TOURNAMENT", chess960Sp: 518 });
      expect(checkSettingsLocks(cur, next({}), withRounds)).toBeNull();
      expect(checkSettingsLocks(cur, next({ chess960Sp: null }), withRounds)).toEqual(CHESS960_BLOCK);
    });
  });

  it("the bracket lock answers before the Chess960 lock", () => {
    expect(
      checkSettingsLocks(current({ type: "KNOCKOUT" }), next({ type: "KNOCKOUT", koGamesPerMatch: 1, chess960: true }), withRounds),
    ).toEqual(KO_BLOCK);
  });
});

describe("online play (docs/plans/online-play.md)", () => {
  it("is locked only while a game runs or is paused", () => {
    expect(isOnlineSettingsLocked(0)).toBe(false);
    expect(isOnlineSettingsLocked(1)).toBe(true);
  });

  it("a field the request does not name, or names unchanged, is no change", () => {
    expect(changesOnlineSettings(current(), next())).toBe(false);
    expect(changesOnlineSettings(current(), next({ onlinePlay: true, onlineBaseMinutes: 15, onlineIncrementSeconds: 10 }))).toBe(false);
    expect(changesOnlineSettings(current(), next({ onlinePlay: false }))).toBe(true);
    expect(changesOnlineSettings(current(), next({ onlineBaseMinutes: 3 }))).toBe(true);
    expect(changesOnlineSettings(current(), next({ onlineIncrementSeconds: 0 }))).toBe(true);
  });

  it("the chat switch is never part of the lock", () => {
    const facts = { roundCount: 1, runningOnlineGames: 4 };
    // The chat is not a lock field: a request naming it changes nothing here.
    const chatOff = { ...next(), onlineChatEnabled: false } as SettingsLockNext;
    expect(checkSettingsLocks(current(), chatOff, facts)).toBeNull();
  });

  it("time control or switch changed while games run → ONLINE_SETTINGS_LOCKED with the count", () => {
    const facts = { roundCount: 1, runningOnlineGames: 2 };
    expect(checkSettingsLocks(current(), next({ onlineBaseMinutes: 5 }), facts)).toEqual(onlineSettingsLockedBlock(2));
    expect(onlineSettingsLockedBlock(2)).toEqual({
      code: "ONLINE_SETTINGS_LOCKED",
      error: { ns: "tournamentApi", key: "onlinePlayLockedWhileGamesRun", params: { count: 2 } },
      params: { count: 2 },
    });
  });

  it("no running game (or the fact not read): the change passes", () => {
    expect(checkSettingsLocks(current(), next({ onlinePlay: false }), { roundCount: 3, runningOnlineGames: 0 })).toBeNull();
    expect(checkSettingsLocks(current(), next({ onlinePlay: false }), { roundCount: 3 })).toBeNull();
  });

  it("an earlier lock wins: Chess960 before online play", () => {
    const facts = { roundCount: 1, runningOnlineGames: 2 };
    expect(checkSettingsLocks(current(), next({ chess960: true, onlinePlay: false }), facts)).toEqual(CHESS960_BLOCK);
  });
});
