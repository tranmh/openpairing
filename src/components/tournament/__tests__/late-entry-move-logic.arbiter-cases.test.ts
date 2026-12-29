/**
 * Arbiter cases: the pure client decisions of late entry and the move
 * dialog — what the add sheet / move dialog / missed-rounds editor offer and
 * send. Rules: late-entry-logic.ts / player-move-logic.ts docs, Phase 4 of
 * docs/plans/arbiter-flexibility.md.
 */
import { describe, expect, it } from "vitest";
import {
  NO_BYE,
  changedMissedRounds,
  defaultSelection,
  editOptions,
  entryClosedNotice,
  fideNarrowed,
  initialEdit,
  initialResult,
  missedRoundsBody,
  noticeOf,
  parseEditValue,
  resultLabelKey,
  roundEditable,
  showsMissedRounds,
  takesMissedRounds,
  type LateEntryInfo,
  type LateEntryKind,
  type MissedRoundsState,
} from "../late-entry-logic";
import { keptGroupNotices, moveBody, moveTargetNeedsLateEntry, moveTargetStarted, type MoveTarget } from "../player-move-logic";

const info = (over: Partial<LateEntryInfo> = {}): LateEntryInfo => ({
  kind: "byes",
  completedRounds: [1, 2, 3],
  openRound: 4,
  allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"],
  defaultResult: "ZERO_POINT_BYE",
  fideMode: "NONE",
  notice: null,
  ...over,
});

describe("takesMissedRounds / showsMissedRounds", () => {
  it.each([
    ["before-start", false],
    ["byes", true],
    ["team-byes", true],
    ["roster", false],
    ["not-paired", false],
  ] as const)("%s takes missed rounds: %s", (kind, takes) => {
    expect(takesMissedRounds(kind as LateEntryKind)).toBe(takes);
  });

  it("Swiss with round 1 only paired (nothing completed): no section", () => {
    expect(showsMissedRounds(info({ completedRounds: [] }))).toBe(false);
  });

  it("a Swiss team with completed rounds: the section shows", () => {
    expect(showsMissedRounds(info({ kind: "team-byes" }))).toBe(true);
  });

  it("a round robin with completed rounds: no section (not paired automatically)", () => {
    expect(showsMissedRounds(info({ kind: "not-paired" }))).toBe(false);
  });

  it("no info yet (still loading): no section", () => {
    expect(showsMissedRounds(null)).toBe(false);
  });
});

describe("initialResult / defaultSelection — what the rounds start with", () => {
  it("the server's default when allowed", () => {
    expect(initialResult({ allowedResults: ["ZERO_POINT_BYE", "BYE"], defaultResult: "BYE" })).toBe("BYE");
  });

  it("FIDE mode narrowed the list below the default: the first allowed", () => {
    expect(initialResult({ allowedResults: ["ZERO_POINT_BYE"], defaultResult: "HALF_POINT_BYE" })).toBe("ZERO_POINT_BYE");
  });

  it("an empty allowed list falls back to the default (never undefined)", () => {
    expect(initialResult({ allowedResults: [], defaultResult: "ZERO_POINT_BYE" })).toBe("ZERO_POINT_BYE");
  });

  it("every completed round is preset, unordered rounds included", () => {
    expect(defaultSelection(info({ completedRounds: [3, 1] }))).toEqual({ 1: "ZERO_POINT_BYE", 3: "ZERO_POINT_BYE" });
  });

  it("roster / not-paired / null: empty selection", () => {
    expect(defaultSelection(info({ kind: "roster" }))).toEqual({});
    expect(defaultSelection(info({ kind: "not-paired" }))).toEqual({});
    expect(defaultSelection(null)).toEqual({});
  });
});

describe("missedRoundsBody — what the add sends", () => {
  it("one entry per completed round, in round order, the choice or the default", () => {
    expect(missedRoundsBody(info({ completedRounds: [3, 1, 2] }), { 2: "BYE" })).toEqual([
      { roundNumber: 1, result: "ZERO_POINT_BYE" },
      { roundNumber: 2, result: "BYE" },
      { roundNumber: 3, result: "ZERO_POINT_BYE" },
    ]);
  });

  it("a stale choice for a round no longer completed (reopened meanwhile) is not sent", () => {
    expect(missedRoundsBody(info({ completedRounds: [1] }), { 1: "HALF_POINT_BYE", 2: "BYE" })).toEqual([
      { roundNumber: 1, result: "HALF_POINT_BYE" },
    ]);
  });

  it("does not reorder the caller's completedRounds array", () => {
    const i = info({ completedRounds: [2, 1] });
    missedRoundsBody(i, {});
    expect(i.completedRounds).toEqual([2, 1]);
  });

  it.each(["roster", "not-paired", "before-start"] as const)("%s sends nothing (the server would answer 400)", (kind) => {
    expect(missedRoundsBody(info({ kind }), { 1: "BYE" })).toEqual([]);
  });

  it("a late entrant in round 2 of a team Swiss sends the one completed round", () => {
    expect(missedRoundsBody(info({ kind: "team-byes", completedRounds: [1], allowedResults: ["ZERO_POINT_BYE", "BYE"] }), {})).toEqual([
      { roundNumber: 1, result: "ZERO_POINT_BYE" },
    ]);
  });
});

describe("entryClosedNotice / fideNarrowed / noticeOf", () => {
  const closed = { code: "ENTRY_TOURNAMENT_COMPLETED" } as never;

  it("the finished-tournament notice is shown whatever the kind, before the start too", () => {
    expect(entryClosedNotice(info({ kind: "before-start", notice: closed }))).toBe(closed);
  });

  it("another notice (open round) is not the closed one", () => {
    expect(entryClosedNotice(info({ notice: { code: "LATE_ENTRY_OPEN_ROUND" } as never }))).toBeNull();
    expect(entryClosedNotice(null)).toBeNull();
  });

  it.each([
    ["ACTIVE", true],
    ["REVOKED", false],
    ["NONE", false],
  ])("FIDE mode %s narrows the choice: %s", (mode, narrowed) => {
    expect(fideNarrowed({ fideMode: mode })).toBe(narrowed);
  });

  it("noticeOf a body without a notice, null or undefined: null", () => {
    expect(noticeOf(undefined)).toBeNull();
    expect(noticeOf(null)).toBeNull();
    expect(noticeOf({})).toBeNull();
    expect(noticeOf({ notice: null })).toBeNull();
  });
});

describe("resultLabelKey", () => {
  it.each([
    [null, "player", "lateEntry.resultNone"],
    [null, "team", "lateEntry.resultNone"],
    ["BYE", "player", "lateEntry.result.BYE"],
    ["BYE", "team", "lateEntry.result.TEAM_BYE"],
    ["ZERO_POINT_BYE", "team", "lateEntry.result.ZERO_POINT_BYE"],
    ["HALF_POINT_BYE", "player", "lateEntry.result.HALF_POINT_BYE"],
  ] as const)("%s for a %s → %s", (result, entity, key) => {
    expect(resultLabelKey(result, entity)).toBe(key);
  });

  it("the entity defaults to a player", () => {
    expect(resultLabelKey("BYE")).toBe("lateEntry.result.BYE");
  });
});

const state = (over: Partial<MissedRoundsState> = {}): MissedRoundsState => ({
  kind: "byes",
  editable: true,
  allowedResults: ["ZERO_POINT_BYE", "HALF_POINT_BYE"],
  fideMode: "ACTIVE",
  rounds: [
    { roundNumber: 1, result: "ZERO_POINT_BYE", hasGame: false },
    { roundNumber: 2, result: null, hasGame: true },
    { roundNumber: 3, result: "BYE", hasGame: false },
  ],
  ...over,
});

describe("the missed-rounds editor", () => {
  it("a round where the player has a game is never editable", () => {
    expect(roundEditable({ editable: true }, { hasGame: true })).toBe(false);
    expect(roundEditable({ editable: false }, { hasGame: false })).toBe(false);
    expect(roundEditable({ editable: true }, { hasGame: false })).toBe(true);
  });

  it("the stored full bye FIDE mode no longer allows stays visible as an option (last)", () => {
    expect(editOptions(state(), "BYE")).toEqual([null, "ZERO_POINT_BYE", "HALF_POINT_BYE", "BYE"]);
  });

  it("an allowed stored result is not listed twice", () => {
    expect(editOptions(state(), "HALF_POINT_BYE")).toEqual([null, "ZERO_POINT_BYE", "HALF_POINT_BYE"]);
  });

  it("no stored result: 'no bye' and the allowed ones", () => {
    expect(editOptions(state(), null)).toEqual([null, "ZERO_POINT_BYE", "HALF_POINT_BYE"]);
  });

  it("a change in a round with a game is never sent (even if the edit map holds one)", () => {
    expect(changedMissedRounds(state(), { 1: "ZERO_POINT_BYE", 2: "BYE", 3: "BYE" })).toEqual([]);
  });

  it("removing a full bye sends result null", () => {
    expect(changedMissedRounds(state(), { 3: null })).toEqual([{ roundNumber: 3, result: null }]);
  });

  it("an edit for a round the state does not know is ignored", () => {
    expect(changedMissedRounds(state(), { 9: "BYE" })).toEqual([]);
  });

  it("a read-only state (roster / not-paired) sends nothing whatever is edited", () => {
    expect(changedMissedRounds(state({ editable: false }), { 1: null, 3: null })).toEqual([]);
  });

  it("changes come in round order whatever the state's order", () => {
    const s = state({
      rounds: [
        { roundNumber: 5, result: null, hasGame: false },
        { roundNumber: 4, result: null, hasGame: false },
      ],
    });
    expect(changedMissedRounds(s, { 5: "ZERO_POINT_BYE", 4: "HALF_POINT_BYE" }).map((c) => c.roundNumber)).toEqual([4, 5]);
  });

  it("initialEdit → changedMissedRounds round-trips to nothing", () => {
    const s = state();
    expect(changedMissedRounds(s, initialEdit(s))).toEqual([]);
  });

  it.each([
    [NO_BYE, null],
    [null, null],
    ["BYE", "BYE"],
    ["HALF_POINT_BYE", "HALF_POINT_BYE"],
  ] as const)("parseEditValue(%j) → %j", (v, out) => {
    expect(parseEditValue(v)).toBe(out);
  });
});

const TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];

describe("the move dialog", () => {
  it.each(TYPES)("%s target not started: reads the late entry only for a WAM (its groups)", (type) => {
    const targets: MoveTarget[] = [{ id: "t", name: "T", type, started: false }];
    expect(moveTargetNeedsLateEntry(targets, "t")).toBe(type === "WAM");
  });

  it.each(TYPES)("%s target started: the late entry is read (missed rounds, notice)", (type) => {
    expect(moveTargetNeedsLateEntry([{ id: "t", name: "T", type, started: true }], "t")).toBe(true);
  });

  it("no choice / an unknown id: nothing read, not started", () => {
    const targets: MoveTarget[] = [{ id: "t", name: "T", type: "WAM", started: true }];
    expect(moveTargetNeedsLateEntry(targets, "")).toBe(false);
    expect(moveTargetStarted(targets, "x")).toBe(false);
  });

  it("started missing on the target counts as not started", () => {
    expect(moveTargetStarted([{ id: "t", name: "T", type: "SWISS" }], "t")).toBe(false);
  });

  it("before the start the body is exactly the target and the players", () => {
    expect(moveBody({ destinationTournamentId: "B", playerIds: ["p1"], missedRounds: [], acknowledge: [], group: "" })).toEqual({
      destinationTournamentId: "B",
      playerIds: ["p1"],
    });
  });

  it("a started WAM target with a group, missed rounds and the accepted block", () => {
    expect(
      moveBody({
        destinationTournamentId: "B",
        playerIds: ["p1", "p2"],
        missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
        acknowledge: ["MOVE_DEST_STARTED"],
        group: "Gruppe 2",
      }),
    ).toEqual({
      destinationTournamentId: "B",
      playerIds: ["p1", "p2"],
      missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
      acknowledge: ["MOVE_DEST_STARTED"],
      group: "Gruppe 2",
    });
  });

  it("the body's arrays are copies: later edits of the dialog state do not change a sent body", () => {
    const ids = ["p1"];
    const body = moveBody({ destinationTournamentId: "B", playerIds: ids, missedRounds: [], acknowledge: [] });
    ids.push("p2");
    expect(body.playerIds).toEqual(["p1"]);
  });

  it("keptGroupNotices: one notice per kept group, the bye-only key, a null group as ''", () => {
    expect(
      keptGroupNotices({
        count: 3,
        moves: [
          { sourcePlayerId: "a", targetPlayerId: "b", mode: "reactivated", missedRounds: [], groupKept: { name: "Anna", group: "A", requested: "B", reason: "WAM_GROUP_SCHEDULE_BOUND", rounds: "1, 2", byesOnly: false } },
          { sourcePlayerId: "c", targetPlayerId: "d", mode: "copied", missedRounds: [] },
          { sourcePlayerId: "e", targetPlayerId: "f", mode: "reactivated", missedRounds: [], groupKept: { name: "Eva", group: null, requested: "C", reason: "WAM_GROUP_SCHEDULE_BOUND", rounds: "1", byesOnly: true } },
        ],
      }),
    ).toEqual([
      { key: "moveGroupKept", params: { name: "Anna", group: "A", requested: "B", rounds: "1, 2" } },
      { key: "moveGroupKeptByes", params: { name: "Eva", group: "", requested: "C", rounds: "1" } },
    ]);
  });

  it("keptGroupNotices of an answer without moves: none", () => {
    expect(keptGroupNotices({ count: 0 })).toEqual([]);
  });
});
