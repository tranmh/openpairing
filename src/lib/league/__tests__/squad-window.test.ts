/**
 * The change window of a started division (league WTO port, phase 3; SVW WTO
 * § 12 (2) Satz 6 / 7). Cases ported from the reference branch's
 * roster-window.test.ts, rewritten against `squadChangeWindow`.
 */
import { describe, expect, it } from "vitest";
import { divisionStarted, roundsToBePlayed, squadChangeWindow, windowParams, type DivisionRounds } from "../squad-window";
import type { SquadChangeWindow } from "../squad-rules";

const NOW = new Date("2026-12-21T12:00:00Z");
const day = (offset: number) => new Date(NOW.getTime() + offset * 86_400_000);
const WTO: SquadChangeWindow = { mode: "UNTIL_NTH_LAST_ROUND", lastRounds: 3, untilDate: null };

/** Nine rounds, one a week; `played` rounds COMPLETED and dated in the past. */
function league(played: number, overrides: Partial<DivisionRounds> = {}): DivisionRounds {
  return {
    totalRounds: 9,
    rounds: Array.from({ length: 9 }, (_, i) => ({ roundNumber: i + 1, status: i < played ? "COMPLETED" : "PAIRED" })),
    schedule: Array.from({ length: 9 }, (_, i) => ({ roundNumber: i + 1, dateTime: day((i + 1 - played) * 7 - 3) })),
    ...overrides,
  };
}

describe("divisionStarted", () => {
  it("a PENDING placeholder is no round yet", () => {
    expect(divisionStarted([])).toBe(false);
    expect(divisionStarted([{ roundNumber: 1, status: "PENDING" }])).toBe(false);
    expect(divisionStarted([{ roundNumber: 1, status: "PAIRED" }])).toBe(true);
  });
});

describe("UNTIL_NTH_LAST_ROUND (WTO § 12 (2) Satz 6: bis zur drittletzten Runde)", () => {
  it("stays open while at least three rounds remain (rounds 7, 8, 9 of 9)", () => {
    for (let played = 0; played <= 6; played++) expect(squadChangeWindow(WTO, league(played), NOW).open).toBe(true);
  });

  it("closes once the third-last round has been played", () => {
    expect(squadChangeWindow(WTO, league(7), NOW)).toEqual({
      open: false,
      reason: { code: "TOO_FEW_ROUNDS_LEFT", remaining: 2, required: 3, untilRound: 7 },
    });
  });

  it("counts a round whose date has come as played, completed or not", () => {
    const d = league(6);
    d.schedule = d.schedule.map((s) => (s.roundNumber === 7 ? { ...s, dateTime: NOW } : s));
    expect(roundsToBePlayed(d, NOW)).toBe(2);
    expect(squadChangeWindow(WTO, d, NOW).open).toBe(false);
  });

  it("counts a completed round as played before its date", () => {
    const d = league(6);
    d.rounds = d.rounds.map((r) => (r.roundNumber === 7 ? { ...r, status: "COMPLETED" } : r));
    expect(squadChangeWindow(WTO, d, NOW).open).toBe(false);
  });

  it("counts an undated round as to be played until it is completed", () => {
    expect(roundsToBePlayed(league(6, { schedule: [] }), NOW)).toBe(3);
  });

  it("reads N from the division", () => {
    expect(squadChangeWindow({ ...WTO, lastRounds: 1 }, league(8), NOW).open).toBe(true);
    expect(squadChangeWindow({ ...WTO, lastRounds: 1 }, league(9), NOW).open).toBe(false);
  });

  it("with a last day too, the earlier of both closes it (Satz 7: Ober-/Verbandsliga bis 31.12.)", () => {
    expect(squadChangeWindow({ ...WTO, untilDate: "2026-12-20" }, league(3), NOW)).toEqual({ open: false, reason: { code: "DATE_PASSED", date: "2026-12-20" } });
    expect(squadChangeWindow({ ...WTO, untilDate: "2026-12-31" }, league(3), NOW).open).toBe(true);
  });
});

describe("other modes", () => {
  it("ALWAYS is open, DIRECTOR_ONLY closed", () => {
    expect(squadChangeWindow({ ...WTO, mode: "ALWAYS" }, league(9), NOW).open).toBe(true);
    expect(squadChangeWindow({ ...WTO, mode: "DIRECTOR_ONLY" }, league(1), NOW)).toEqual({ open: false, reason: { code: "DIRECTOR_ONLY" } });
  });

  it("UNTIL_DATE closes after the league day of the date", () => {
    expect(squadChangeWindow({ ...WTO, mode: "UNTIL_DATE", untilDate: "2026-12-21" }, league(3), NOW).open).toBe(true);
    expect(squadChangeWindow({ ...WTO, mode: "UNTIL_DATE", untilDate: "2026-12-20" }, league(3), NOW).open).toBe(false);
    expect(squadChangeWindow({ ...WTO, mode: "UNTIL_DATE", untilDate: null }, league(9), NOW).open).toBe(true);
  });
});

describe("windowParams", () => {
  it("one parameter set per reason, every key present", () => {
    expect(windowParams({ code: "TOO_FEW_ROUNDS_LEFT", remaining: 2, required: 3, untilRound: 7 }, "Bezirksliga")).toEqual({
      reason: "TOO_FEW_ROUNDS_LEFT",
      division: "Bezirksliga",
      date: "",
      round: 7,
      remaining: 2,
    });
    expect(windowParams({ code: "DIRECTOR_ONLY" }, "X")).toMatchObject({ reason: "DIRECTOR_ONLY", round: 0 });
  });
});
