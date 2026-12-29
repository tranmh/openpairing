import { describe, it, expect } from "vitest";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";

const base = { ...tournamentDefaults, name: "Test Open" };

describe("tournamentFormSchema.fideEventCode", () => {
  it("accepts a normal event code", () => {
    const result = tournamentFormSchema.safeParse({ ...base, fideEventCode: "123456" });
    expect(result.success).toBe(true);
  });

  it("accepts omitting the event code", () => {
    const result = tournamentFormSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it("rejects an over-long event code", () => {
    const result = tournamentFormSchema.safeParse({
      ...base,
      fideEventCode: "x".repeat(101),
    });
    expect(result.success).toBe(false);
  });
});

describe("tournamentFormSchema.isSchoolTournament", () => {
  it("defaults to false when omitted", () => {
    expect(tournamentDefaults.isSchoolTournament).toBe(false);
  });

  it("accepts an explicit true", () => {
    const result = tournamentFormSchema.safeParse({ ...base, isSchoolTournament: true });
    expect(result.success).toBe(true);
    expect(result.data!.isSchoolTournament).toBe(true);
  });

  it("accepts an explicit false", () => {
    const result = tournamentFormSchema.safeParse({ ...base, isSchoolTournament: false });
    expect(result.success).toBe(true);
    expect(result.data!.isSchoolTournament).toBe(false);
  });
});

// altbach-day FINDING-17 / FINDING-18: create and settings refuse the options
// a team system does not have.
describe("tournamentFormSchema: team bracket format and round-robin modes", () => {
  const issuesAt = (data: object, path: string) => {
    const r = tournamentFormSchema.safeParse({ ...base, ...data });
    return r.success ? [] : r.error.issues.filter((i) => i.path.join(".") === path);
  };

  test("KNOCKOUT_TEAM refuses double elimination; KNOCKOUT keeps it", () => {
    expect(issuesAt({ type: "KNOCKOUT_TEAM", boardCount: 4, koBracketFormat: "DOUBLE_ELIMINATION" }, "koBracketFormat")).toHaveLength(1);
    expect(issuesAt({ type: "KNOCKOUT_TEAM", boardCount: 4, koBracketFormat: "SINGLE_ELIMINATION" }, "koBracketFormat")).toHaveLength(0);
    expect(issuesAt({ type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION" }, "koBracketFormat")).toHaveLength(0);
  });

  test("RR_TEAM refuses the Scheveningen and simultaneous modes; ROUND_ROBIN keeps all four", () => {
    for (const rrMode of ["scheveningen", "simultaneous"]) {
      expect(issuesAt({ type: "RR_TEAM", boardCount: 4, rrMode }, "rrMode"), rrMode).toHaveLength(1);
      expect(issuesAt({ type: "ROUND_ROBIN", rrMode }, "rrMode"), rrMode).toHaveLength(0);
    }
    for (const rrMode of ["standard", "manual"]) {
      expect(issuesAt({ type: "RR_TEAM", boardCount: 4, rrMode }, "rrMode"), rrMode).toHaveLength(0);
    }
  });
});

// altbach-day FINDING-16: what a team bye is worth, settable at create and in
// the settings, limited to the values the scoring system has.
describe("tournamentFormSchema.matchPointsForBye", () => {
  const ok = (data: object) => tournamentFormSchema.safeParse({ ...base, ...data }).success;

  test.each([
    ["MATCH_POINTS_2_1_0", [0, 1, 2], [3]],
    ["GAME_POINTS_3_1_0", [0, 1, 3], [2, 4]],
    ["GAME_POINTS_1_HALF_0", [0, 1, 2, 3, 4], [5]],
  ] as const)("%s: %o allowed, %o refused (4 boards)", (pairingsAccordingTo, allowed, refused) => {
    for (const type of ["SWISS_TEAM", "RR_TEAM"] as const) {
      for (const v of allowed) expect(ok({ type, boardCount: 4, pairingsAccordingTo, matchPointsForBye: v }), `${type} ${v}`).toBe(true);
      for (const v of refused) expect(ok({ type, boardCount: 4, pairingsAccordingTo, matchPointsForBye: v }), `${type} ${v}`).toBe(false);
    }
  });

  test("absent is accepted (the stored value stays); an individual type ignores it", () => {
    expect(ok({ type: "SWISS_TEAM", boardCount: 4, matchPointsForBye: undefined })).toBe(true);
    expect(ok({ type: "SWISS", matchPointsForBye: 7 })).toBe(true);
  });
});

describe("tournamentFormSchema: online play (docs/plans/online-play.md)", () => {
  const base = { ...tournamentDefaults, name: "Online Open" };

  it("the defaults are the column defaults: off, 15 minutes + 10 seconds, chat on", () => {
    expect(tournamentDefaults).toMatchObject({
      onlinePlay: false,
      onlineBaseMinutes: 15,
      onlineIncrementSeconds: 10,
      onlineChatEnabled: true,
    });
  });

  it("accepts a time control within the bounds", () => {
    const parsed = tournamentFormSchema.parse({ ...base, onlinePlay: true, onlineBaseMinutes: 1, onlineIncrementSeconds: 0, onlineChatEnabled: false });
    expect(parsed).toMatchObject({ onlinePlay: true, onlineBaseMinutes: 1, onlineIncrementSeconds: 0, onlineChatEnabled: false });
    expect(tournamentFormSchema.safeParse({ ...base, onlineBaseMinutes: 180, onlineIncrementSeconds: 60 }).success).toBe(true);
  });

  it.each([
    ["base 0", { onlineBaseMinutes: 0 }, "onlineBaseMinutes"],
    ["base 181", { onlineBaseMinutes: 181 }, "onlineBaseMinutes"],
    ["base not whole", { onlineBaseMinutes: 2.5 }, "onlineBaseMinutes"],
    ["increment -1", { onlineIncrementSeconds: -1 }, "onlineIncrementSeconds"],
    ["increment 61", { onlineIncrementSeconds: 61 }, "onlineIncrementSeconds"],
  ])("refuses %s", (_label, over, path) => {
    const result = tournamentFormSchema.safeParse({ ...base, ...over });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0])).toContain(path);
  });

  it("absent fields stay absent (a settings PUT keeps the stored values)", () => {
    const { onlinePlay: _a, onlineBaseMinutes: _b, onlineIncrementSeconds: _c, onlineChatEnabled: _d, ...rest } = base;
    const parsed = tournamentFormSchema.parse(rest);
    expect(parsed.onlinePlay).toBeUndefined();
    expect(parsed.onlineBaseMinutes).toBeUndefined();
  });
});
