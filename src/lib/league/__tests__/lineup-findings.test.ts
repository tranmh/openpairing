import { describe, expect, it } from "vitest";
import {
  findingsOfViolations,
  findingsValue,
  officialFindingsJson,
  openFindings,
  playersAtBoards,
  readFindings,
  replaceStageFindings,
  sameFindings,
  shortSide,
  shortSideOfficialResults,
  type LineupFinding,
  type PresenceBoard,
} from "../lineup-findings";
import type { BoardOutcome, LineupViolation } from "../lineup-rules";

/** League WTO port, phase 4: the findings of a lineup (SVW WTO §§ 12 (4), 13, 14 (3), 15 (3)). */

const now = new Date("2026-10-11T12:00:00Z");
const later = new Date("2026-10-12T08:00:00Z");
const names = new Map([
  ["e1", "Anna A"],
  ["e2", "Bert B"],
]);

describe("findingsOfViolations", () => {
  const violations: LineupViolation[] = [
    { rule: "boardOrder", side: "home", board: 1, person: "e2", params: { position: 2 } },
    { rule: "duplicate", side: "home", board: 1, boards: [1, 3], person: "e1" },
    { rule: "guestQuota", side: "home", board: null, params: { count: 3, limit: 2 } },
    { rule: "tooHigh", side: "away", board: 2, person: "e1" },
  ];

  it("one finding per violation and board of the side, by the lineup's name, open", () => {
    const f = findingsOfViolations(violations, { side: "home", stage: "lineup", names, now });
    expect(f).toEqual([
      { rule: "boardOrder", stage: "lineup", board: 1, name: "Bert B", params: { position: 2 }, foundAt: now.toISOString(), acceptedById: null, acceptedAt: null },
      { rule: "duplicate", stage: "lineup", board: 1, name: "Anna A", foundAt: now.toISOString(), acceptedById: null, acceptedAt: null },
      { rule: "duplicate", stage: "lineup", board: 3, name: "Anna A", foundAt: now.toISOString(), acceptedById: null, acceptedAt: null },
      { rule: "guestQuota", stage: "lineup", board: null, name: null, params: { count: 3, limit: 2 }, foundAt: now.toISOString(), acceptedById: null, acceptedAt: null },
    ]);
    expect(openFindings(f)).toHaveLength(4);
  });

  it("accepted by the director's submission: who and when", () => {
    const f = findingsOfViolations(violations, { side: "away", stage: "lineup", names, now, accepted: { byId: "director" } });
    expect(f).toEqual([{ rule: "tooHigh", stage: "lineup", board: 2, name: "Anna A", foundAt: now.toISOString(), acceptedById: "director", acceptedAt: now.toISOString() }]);
    expect(openFindings(f)).toEqual([]);
  });
});

describe("replaceStageFindings", () => {
  const first = findingsOfViolations([{ rule: "sameDay", side: "home", board: 1, person: "e1", params: { count: 1 } }], { side: "home", stage: "report", names, now });
  const lineup = findingsOfViolations([{ rule: "tooHigh", side: "home", board: 2, person: "e2" }], { side: "home", stage: "lineup", names, now });

  it("keeps the other stage, the first time of a breach found again, its acceptance and its sanction", () => {
    const stored: LineupFinding[] = [...lineup, { ...first[0], sanction: "lifted" }];
    const again = findingsOfViolations([{ rule: "sameDay", side: "home", board: 1, person: "e1", params: { count: 2 } }], { side: "home", stage: "report", names, now: later });
    const next = replaceStageFindings(stored, "report", again);
    expect(next).toEqual([...lineup, { ...first[0], params: { count: 2 }, sanction: "lifted" }]);
  });

  it("drops a breach no longer found; takes a fresh acceptance", () => {
    expect(replaceStageFindings([...lineup, ...first], "report", [])).toEqual(lineup);
    const accepted = findingsOfViolations([{ rule: "tooHigh", side: "home", board: 2, person: "e2" }], { side: "home", stage: "lineup", names, now: later, accepted: { byId: "d" } });
    expect(replaceStageFindings(lineup, "lineup", accepted)).toEqual([{ ...lineup[0], acceptedById: "d", acceptedAt: later.toISOString() }]);
    expect(sameFindings(lineup, replaceStageFindings(lineup, "lineup", lineup))).toBe(true);
  });
});

describe("reading and showing", () => {
  it("readFindings is lenient: unknown rules and shapes are dropped, missing fields defaulted", () => {
    expect(readFindings(null)).toEqual([]);
    expect(readFindings({ rule: "tooHigh" })).toEqual([]);
    expect(readFindings([{ rule: "nope" }, 7, { rule: "teamList", board: 4, name: "X", params: { a: 1, b: "s" }, sanction: "other" }])).toEqual([
      { rule: "teamList", stage: "lineup", board: 4, name: "X", params: { a: 1 }, foundAt: new Date(0).toISOString(), acceptedById: null, acceptedAt: null },
    ]);
    expect(findingsValue([])).toBeNull();
  });

  it("officialFindingsJson: no user id, an accepted flag", () => {
    const f = findingsOfViolations([{ rule: "tooHigh", side: "home", board: 2, person: "e2" }], { side: "home", stage: "lineup", names, now, accepted: { byId: "secret-user" } });
    const shown = officialFindingsJson([{ ...f[0], sanction: "applied" }]);
    expect(shown).toEqual([{ rule: "tooHigh", stage: "lineup", board: 2, name: "Bert B", foundAt: now.toISOString(), accepted: true, sanction: "applied" }]);
    expect(JSON.stringify(shown)).not.toContain("secret-user");
  });
});

describe("§ 15 (3): the players at the boards", () => {
  // Four boards, the away team White on the odd boards (§ 14 (2)).
  const board = (n: number, home: string | null, away: string | null, result: string): PresenceBoard => {
    const whiteIsHome = n % 2 === 0;
    return { boardNumber: n, result, whiteIsHome, whitePlayerId: whiteIsHome ? home : away, blackPlayerId: whiteIsHome ? away : home };
  };
  const outcome = (homeForfeit: boolean, awayForfeit = false): BoardOutcome => ({ homeForfeit, awayForfeit });

  it("counts a seat with a player whose board the side did not lose by forfeit; undecided boards do not count", () => {
    const boards = [board(1, "h1", "a1", "DRAW"), board(2, "h2", "a2", "x"), board(3, "h3", "a3", "x"), board(4, null, "a4", "x")];
    const outcomes = new Map<number, BoardOutcome>([
      [1, outcome(false)],
      [2, outcome(true)],
      [4, outcome(true)],
    ]);
    expect(playersAtBoards(boards, "home", outcomes)).toBe(1);
    expect(playersAtBoards(boards, "away", outcomes)).toBe(3);
  });

  it("shortSide: one side below the minimum; both short is left to the director; null = off", () => {
    expect(shortSide({ home: 3, away: 4 }, 4)).toBe("home");
    expect(shortSide({ home: 4, away: 1 }, 4)).toBe("away");
    expect(shortSide({ home: 3, away: 3 }, 4)).toBe("both");
    expect(shortSide({ home: 4, away: 4 }, 4)).toBeNull();
    expect(shortSide({ home: 0, away: 0 }, null)).toBeNull();
  });

  it("shortSideOfficialResults: every board won by forfeit by the other side, by colour", () => {
    const boards = [{ id: "b1", whiteIsHome: false }, { id: "b2", whiteIsHome: true }];
    expect(shortSideOfficialResults(boards, "home")).toEqual([
      { boardPairingId: "b1", officialResult: "WHITE_WIN_FORFEIT" },
      { boardPairingId: "b2", officialResult: "BLACK_WIN_FORFEIT" },
    ]);
    expect(shortSideOfficialResults(boards, "away")).toEqual([
      { boardPairingId: "b1", officialResult: "BLACK_WIN_FORFEIT" },
      { boardPairingId: "b2", officialResult: "WHITE_WIN_FORFEIT" },
    ]);
  });
});
