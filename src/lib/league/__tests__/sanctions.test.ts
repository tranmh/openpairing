import { describe, expect, it } from "vitest";
import type { LineupFinding } from "../lineup-findings";
import { nominatedTooLow, sanctionKindOf, sanctionOption, sanctionPlan, sideSanctionKind, type SanctionBoard } from "../sanctions";

/**
 * The director's one-click sanctions (league WTO port, phase 4 review):
 * SVW WTO § 15 (4) Satz 1 (an ineligible player: the whole match) and § 15 (3)
 * Satz 3 (a wrong order: the players nominated too low lose their games).
 */

const finding = (rule: LineupFinding["rule"], extra: Partial<LineupFinding> = {}): LineupFinding => ({
  rule,
  stage: "lineup",
  board: 1,
  name: "X",
  foundAt: "2026-10-10T10:00:00.000Z",
  acceptedById: null,
  acceptedAt: null,
  ...extra,
});

const boards: SanctionBoard[] = [1, 2, 3, 4].map((n) => ({ id: `b${n}`, boardNumber: n, result: "DRAW", whiteIsHome: n % 2 === 1 }));
const now = new Date("2026-10-12T08:00:00Z");

describe("nominatedTooLow (§ 15 (3) Satz 3: a player below a player who ranks after him on the list)", () => {
  it("one swap of two neighbours: the higher-listed player seated lower loses", () => {
    expect(nominatedTooLow([{ board: 1, position: 2 }, { board: 2, position: 1 }, { board: 3, position: 3 }, { board: 4, position: 4 }])).toEqual([2]);
  });
  it("a player dropped several boards: only he is too low", () => {
    expect(nominatedTooLow([{ board: 1, position: 2 }, { board: 2, position: 3 }, { board: 3, position: 4 }, { board: 4, position: 1 }])).toEqual([4]);
  });
  it("a correct lineup, gaps in the list included: none", () => {
    expect(nominatedTooLow([{ board: 1, position: 1 }, { board: 2, position: 3 }, { board: 3, position: 6 }, { board: 4, position: 7 }])).toEqual([]);
  });
  it("two players moved up: everyone below them who ranks before them is too low", () => {
    expect(nominatedTooLow([{ board: 1, position: 3 }, { board: 2, position: 4 }, { board: 3, position: 1 }, { board: 4, position: 2 }])).toEqual([3, 4]);
  });
  it("a player outside the list has no order to judge", () => {
    expect(nominatedTooLow([{ board: 1, position: null }, { board: 2, position: 1 }])).toEqual([]);
  });
});

describe("the sanction a side's findings call for", () => {
  it("classifies the rules: eligibility → § 15 (4), order → § 15 (3) Satz 3, the rest none", () => {
    for (const r of ["notApproved", "notValid", "teamList", "lockIn", "sameDay", "forfeitCap", "notInSquad"] as const) expect(sanctionKindOf(r)).toBe("ineligible");
    for (const r of ["boardOrder", "tooHigh"] as const) expect(sanctionKindOf(r)).toBe("order");
    for (const r of ["minPlayers", "guestQuota", "emptyNotLast", "duplicate"] as const) expect(sanctionKindOf(r)).toBeNull();
  });
  it("both on one side: § 15 (4) wins", () => {
    expect(sideSanctionKind([finding("boardOrder"), finding("teamList")])).toBe("ineligible");
    expect(sideSanctionKind([finding("tooHigh")])).toBe("order");
    expect(sideSanctionKind([finding("minPlayers")])).toBeNull();
  });
});

describe("sanctionPlan", () => {
  const base = { side: "home" as const, lift: false, other: [], boards, tooLow: [2], userId: "dir", now };

  it("§ 15 (4): every board a forfeit win for the opponent; the findings marked, by whom and when", () => {
    const plan = sanctionPlan({ ...base, own: [finding("teamList"), finding("boardOrder", { board: 2 })] });
    expect(plan).toMatchObject({ ok: true, kind: "ineligible", boards: [1, 2, 3, 4] });
    if (!plan.ok) throw new Error();
    // Home is white on boards 1 and 3: the opponent (black) wins those; black on 2 and 4: white wins.
    expect(plan.official).toEqual([
      { boardPairingId: "b1", officialResult: "BLACK_WIN_FORFEIT" },
      { boardPairingId: "b2", officialResult: "WHITE_WIN_FORFEIT" },
      { boardPairingId: "b3", officialResult: "BLACK_WIN_FORFEIT" },
      { boardPairingId: "b4", officialResult: "WHITE_WIN_FORFEIT" },
    ]);
    expect(plan.findings.every((f) => f.sanction === "applied" && f.sanctionById === "dir" && f.sanctionAt === now.toISOString())).toBe(true);
  });

  it("§ 15 (3) Satz 3: only the boards nominated too low (-:+)", () => {
    const plan = sanctionPlan({ ...base, own: [finding("boardOrder", { board: 2 })] });
    expect(plan).toMatchObject({ ok: true, kind: "order", boards: [2], official: [{ boardPairingId: "b2", officialResult: "WHITE_WIN_FORFEIT" }] });
  });

  it("refusals: nothing to sanction, already applied, the other side sanctioned, open boards, nobody too low", () => {
    expect(sanctionPlan({ ...base, own: [finding("minPlayers")] })).toEqual({ ok: false, code: "reportSanctionNone" });
    expect(sanctionPlan({ ...base, own: [finding("teamList", { sanction: "applied" })] })).toEqual({ ok: false, code: "reportSanctionApplied" });
    expect(sanctionPlan({ ...base, own: [finding("teamList")], other: [finding("minPlayers", { sanction: "applied" })] })).toEqual({ ok: false, code: "reportSanctionOtherSide" });
    const open = boards.map((b, i) => (i === 0 ? { ...b, result: "NOT_PLAYED" } : b));
    expect(sanctionPlan({ ...base, own: [finding("teamList")], boards: open })).toEqual({ ok: false, code: "reportSanctionIncomplete" });
    expect(sanctionPlan({ ...base, own: [finding("boardOrder")], tooLow: [] })).toEqual({ ok: false, code: "reportSanctionNoBoards" });
  });

  it("lift: the official score of the covered boards cleared, the findings marked lifted", () => {
    const applied = finding("boardOrder", { board: 2, sanction: "applied", sanctionById: "dir", sanctionAt: "x", sanctionBoards: [2] });
    const plan = sanctionPlan({ ...base, lift: true, own: [applied] });
    expect(plan).toMatchObject({ ok: true, kind: "order", boards: [2], official: [{ boardPairingId: "b2", officialResult: null }] });
    if (!plan.ok) throw new Error();
    expect(plan.findings[0]).toMatchObject({ sanction: "lifted", sanctionById: "dir", sanctionAt: now.toISOString() });
    expect(sanctionPlan({ ...base, lift: true, own: [finding("teamList")] })).toEqual({ ok: false, code: "reportSanctionNotApplied" });
    // An automatic § 15 (3) Satz 1 sanction still standing keeps its official score.
    const keep = sanctionPlan({ ...base, lift: true, own: [applied, finding("minPlayers", { stage: "report", sanction: "applied" })] });
    expect(keep).toMatchObject({ ok: true, official: [] });
  });
});

describe("sanctionOption (the director's button)", () => {
  it("offers the sanction the findings call for, with its boards; a standing one to lift", () => {
    expect(sanctionOption([finding("boardOrder")], [3], [1, 2, 3, 4])).toEqual({ kind: "order", boards: [3], applied: false });
    expect(sanctionOption([finding("sameDay")], [], [1, 2, 3, 4])).toEqual({ kind: "ineligible", boards: [1, 2, 3, 4], applied: false });
    expect(sanctionOption([finding("boardOrder")], [], [1, 2, 3, 4])).toBeNull();
    expect(sanctionOption([finding("guestQuota")], [], [1, 2, 3, 4])).toBeNull();
    expect(sanctionOption([finding("tooHigh", { sanction: "applied", sanctionBoards: [4] })], [], [1, 2, 3, 4])).toEqual({ kind: "order", boards: [4], applied: true });
  });
});
