/**
 * Arbiter view of the tournament form (`tournamentFormSchema`): what an
 * arbiter may type into the create / settings form, per field and across
 * fields, for every tournament type.
 */
import { describe, expect, it } from "vitest";
import {
  tournamentConvertTypeSchema,
  tournamentDefaults,
  tournamentFormSchema,
  type TournamentFormValues,
} from "../tournament";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

const base: TournamentFormValues = { ...tournamentDefaults, name: "Stadtmeisterschaft 2026" };

function parse(patch: Record<string, unknown>) {
  return tournamentFormSchema.safeParse({ ...base, ...patch });
}
function ok(patch: Record<string, unknown>): boolean {
  return parse(patch).success;
}
function issuePaths(patch: Record<string, unknown>): string[] {
  const r = parse(patch);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
}

describe("tournament name (what the arbiter types first)", () => {
  it.each([
    ["empty", ""],
    ["one space", " "],
    ["only blanks", "     "],
    ["tab and newline", "\t\n"],
  ])("rejects a %s name", (_label, name) => {
    expect(issuePaths({ name })).toContain("name");
  });

  it("trims surrounding blanks from the stored name", () => {
    const r = parse({ name: "  Open Ulm 2026  " });
    expect(r.success && r.data.name).toBe("Open Ulm 2026");
  });

  it.each([
    ["German umlauts", "Württembergische Meisterschaft – Jugend Ü50"],
    ["Cyrillic", "Чемпионат Москвы"],
    ["Arabic (RTL)", "بطولة الشطرنج"],
    ["Chinese", "国际象棋公开赛"],
    ["emoji", "Blitz ♟️ Nacht"],
    ["a single character", "X"],
  ])("keeps a %s name unchanged", (_label, name) => {
    const r = parse({ name });
    expect(r.success && r.data.name).toBe(name);
  });

  it("accepts a very long name (no length cap on the tournament name)", () => {
    expect(ok({ name: "A".repeat(500) })).toBe(true);
  });
});

describe("rounds (1..99 whole rounds)", () => {
  it.each([
    [1, true],
    [2, true],
    [9, true],
    [99, true],
    [0, false],
    [-1, false],
    [100, false],
    [7.5, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
  ])("rounds = %s → valid %s", (rounds, valid) => {
    expect(ok({ rounds })).toBe(valid);
  });

  it.each([["7"], [null], [undefined], [true]])("rejects a non-number rounds value %s", (rounds) => {
    expect(issuePaths({ rounds })).toContain("rounds");
  });
});

describe("boardCount (team boards, 1..99, optional)", () => {
  it.each([
    [1, true],
    [4, true],
    [8, true],
    [99, true],
    [0, false],
    [100, false],
    [2.5, false],
    [-4, false],
  ])("boardCount = %s → valid %s", (boardCount, valid) => {
    expect(ok({ type: "SWISS_TEAM", boardCount })).toBe(valid);
  });

  it("may be omitted for an individual tournament", () => {
    const { boardCount: _drop, ...rest } = { ...base, boardCount: undefined };
    expect(tournamentFormSchema.safeParse(rest).success).toBe(true);
  });
});

describe("points for a bye (0..1)", () => {
  it.each([
    [0, true],
    [0.5, true],
    [1, true],
    [-0.5, false],
    [1.5, false],
    [2, false],
  ])("pointsForBye = %s → valid %s", (pointsForBye, valid) => {
    expect(ok({ pointsForBye })).toBe(valid);
  });

  it.each([
    [0, true],
    [0.5, true],
    [1, true],
    [-1, false],
    [1.01, false],
  ])("pointsForRequestedBye = %s → valid %s", (pointsForRequestedBye, valid) => {
    expect(ok({ pointsForRequestedBye })).toBe(valid);
  });

  it("is a required number: a string '1' from a careless API client is refused", () => {
    expect(issuePaths({ pointsForBye: "1" })).toContain("pointsForBye");
  });
});

describe("team bye match points per scoring system", () => {
  // MATCH_POINTS_2_1_0: lost 0 / drawn 1 / won 2. GAME_POINTS_3_1_0: 0 / 1 / 3.
  // GAME_POINTS_1_HALF_0: 0..boards board points.
  it.each([
    ["MATCH_POINTS_2_1_0", 0, true],
    ["MATCH_POINTS_2_1_0", 1, true],
    ["MATCH_POINTS_2_1_0", 2, true],
    ["MATCH_POINTS_2_1_0", 3, false],
    ["GAME_POINTS_3_1_0", 3, true],
    ["GAME_POINTS_3_1_0", 2, false],
    ["GAME_POINTS_3_1_0", 1, true],
  ])("%s with %s match points for a bye → valid %s", (pairingsAccordingTo, matchPointsForBye, valid) => {
    expect(ok({ type: "SWISS_TEAM", boardCount: 4, pairingsAccordingTo, matchPointsForBye })).toBe(valid);
  });

  it.each([
    [4, 0, true],
    [4, 2, true],
    [4, 4, true],
    [4, 5, false],
    [6, 6, true],
    [6, 7, false],
  ])("board points: %s boards, a bye worth %s → valid %s", (boardCount, matchPointsForBye, valid) => {
    expect(
      ok({ type: "RR_TEAM", boardCount, pairingsAccordingTo: "GAME_POINTS_1_HALF_0", matchPointsForBye }),
    ).toBe(valid);
  });

  it("without a board count a board-point bye is checked against one board (0 or 1)", () => {
    expect(ok({ type: "SWISS_TEAM", boardCount: undefined, matchPointsForBye: 1 })).toBe(true);
    expect(issuePaths({ type: "SWISS_TEAM", boardCount: undefined, matchPointsForBye: 2 })).toContain(
      "matchPointsForBye",
    );
  });

  it("an individual tournament ignores the team bye value (no cross-field error)", () => {
    expect(ok({ type: "SWISS", matchPointsForBye: 7 })).toBe(true);
  });

  it.each([[-1], [100], [1.5]])("rejects the out-of-range value %s on the field itself", (matchPointsForBye) => {
    expect(issuePaths({ type: "SWISS", matchPointsForBye })).toContain("matchPointsForBye");
  });
});

describe("all seven tournament types with their own settings", () => {
  const ko = { koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" };

  it.each(TOURNAMENT_TYPES)("defaults (with the knockout fields set) validate for %s", (type) => {
    expect(ok({ type, ...ko })).toBe(true);
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s without a bracket format is refused on koBracketFormat", (type) => {
    expect(issuePaths({ type, koBracketFormat: undefined })).toContain("koBracketFormat");
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s without a seeding method is refused on koSeedingMethod", (type) => {
    expect(issuePaths({ type, koSeedingMethod: undefined })).toContain("koSeedingMethod");
  });

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])(
    "%s does not need knockout fields",
    (type) => {
      expect(ok({ type, koBracketFormat: undefined, koSeedingMethod: undefined })).toBe(true);
    },
  );

  it("double elimination with both grand-final modes is accepted for an individual knockout", () => {
    for (const koGrandFinalMode of ["SINGLE_FINAL", "BRACKET_RESET"]) {
      expect(ok({ type: "KNOCKOUT", koBracketFormat: "DOUBLE_ELIMINATION", koGrandFinalMode })).toBe(true);
    }
  });

  it("double elimination is refused for a team knockout", () => {
    expect(issuePaths({ type: "KNOCKOUT_TEAM", koBracketFormat: "DOUBLE_ELIMINATION" })).toContain(
      "koBracketFormat",
    );
  });

  it.each([
    ["standard", true],
    ["manual", true],
    ["scheveningen", false],
    ["simultaneous", false],
  ])("RR_TEAM with rrMode %s → valid %s", (rrMode, valid) => {
    expect(ok({ type: "RR_TEAM", rrMode })).toBe(valid);
  });

  it.each(["standard", "scheveningen", "simultaneous", "manual"])(
    "an individual round robin takes rrMode %s",
    (rrMode) => {
      expect(ok({ type: "ROUND_ROBIN", rrMode })).toBe(true);
    },
  );

  it("an unknown rrMode is refused for every type", () => {
    expect(issuePaths({ type: "ROUND_ROBIN", rrMode: "berger" })).toContain("rrMode");
  });

  it.each([
    [1, true],
    [4, true],
    [0, false],
    [10, true],
    [1.5, false],
  ])("replays = %s → valid %s", (replays, valid) => {
    expect(ok({ type: "ROUND_ROBIN", replays })).toBe(valid);
  });

  it.each([
    [1, true],
    [2, true],
    [6, true],
    [0, false],
    [7, false],
    [1.5, false],
  ])("koGamesPerMatch = %s → valid %s", (koGamesPerMatch, valid) => {
    expect(ok({ type: "KNOCKOUT", koGamesPerMatch })).toBe(valid);
  });

  it.each(["MANUAL", "ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL"])("KO tiebreak policy %s is accepted", (p) => {
    expect(ok({ type: "KNOCKOUT", koTiebreakPolicy: p })).toBe(true);
  });

  it.each([
    ["koTiebreakRapidTime", ""],
    ["koTiebreakBlitzTime", "x".repeat(33)],
    ["koTiebreakArmageddonWhiteTime", ""],
    ["koTiebreakArmageddonBlackTime", "9".repeat(33)],
  ])("refuses %s = %j (1..32 characters)", (field, value) => {
    expect(issuePaths({ type: "KNOCKOUT", [field]: value })).toContain(field);
  });

  it("accepts a 32-character tiebreak time control (upper bound)", () => {
    expect(ok({ type: "KNOCKOUT", koTiebreakRapidTime: "1".repeat(32) })).toBe(true);
  });
});

describe("FIDE mode is individual Swiss only", () => {
  it.each(TOURNAMENT_TYPES.filter((t) => t !== "SWISS"))("ACTIVE is refused for %s", (type) => {
    expect(
      issuePaths({ type, fideMode: "ACTIVE", koBracketFormat: "SINGLE_ELIMINATION", koSeedingMethod: "BY_RATING" }),
    ).toContain("fideMode");
  });

  it("ACTIVE with SWISS is accepted", () => {
    expect(ok({ type: "SWISS", fideMode: "ACTIVE" })).toBe(true);
  });

  it("REVOKED is a type-independent state (break-glass already happened)", () => {
    expect(ok({ type: "ROUND_ROBIN", fideMode: "REVOKED" })).toBe(true);
  });
});

describe("club protection thresholds", () => {
  it("round and score thresholds are accepted with club protection on", () => {
    expect(ok({ clubProtection: true, clubProtectionUntilRound: 5, clubProtectionMinScore: 2.5 })).toBe(true);
  });

  it.each([
    [1, true],
    [99, true],
    [0, false],
    [100, false],
  ])("clubProtectionUntilRound = %s → valid %s", (clubProtectionUntilRound, valid) => {
    expect(ok({ clubProtection: true, clubProtectionUntilRound })).toBe(valid);
  });

  it("a minimum score of 0 is a real threshold (not 'unset')", () => {
    expect(issuePaths({ clubProtection: false, clubProtectionMinScore: 0 })).toContain("clubProtectionMinScore");
  });

  it("a negative minimum score is refused", () => {
    expect(issuePaths({ clubProtection: true, clubProtectionMinScore: -0.5 })).toContain("clubProtectionMinScore");
  });
});

describe("Chess960 preset position", () => {
  it.each([
    [0, true],
    [518, true], // the classical start
    [959, true],
    [960, false],
    [-1, false],
    [12.5, false],
  ])("chess960Sp = %s in tournament mode → valid %s", (chess960Sp, valid) => {
    expect(ok({ chess960: true, chess960Mode: "TOURNAMENT", chess960Sp })).toBe(valid);
  });

  it.each(["ROUND", "GAME"])("a preset position in %s mode is dead config and refused", (chess960Mode) => {
    expect(issuePaths({ chess960: true, chess960Mode, chess960Sp: 100 })).toContain("chess960Sp");
  });

  it("a preset position with Chess960 off is refused", () => {
    expect(issuePaths({ chess960: false, chess960Mode: "TOURNAMENT", chess960Sp: 100 })).toContain("chess960Sp");
  });

  it("a null preset is always fine (random draw)", () => {
    expect(ok({ chess960: true, chess960Mode: "GAME", chess960Sp: null })).toBe(true);
  });
});

describe("unrated players policy", () => {
  it("BLANKET_DEFAULT needs a default rating", () => {
    expect(issuePaths({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: null })).toContain(
      "unratedDefaultRating",
    );
  });

  it.each([
    [100, true],
    [1000, true],
    [3500, true],
    [99, false],
    [3501, false],
    [0, false],
    [1200.5, false],
  ])("default rating %s → valid %s", (unratedDefaultRating, valid) => {
    expect(ok({ unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating })).toBe(valid);
  });
});

describe("federation code (TRF 032 line)", () => {
  it.each([
    ["GER", "GER"],
    ["ger", "GER"],
    [" aut ", "AUT"],
    ["Sui", "SUI"],
  ])("%j is stored as %s", (federation, stored) => {
    const r = parse({ federation });
    expect(r.success && r.data.federation).toBe(stored);
  });

  it.each([["DE"], ["GERM"], ["G3R"], ["ÖST"], ["G E"]])("%j is refused", (federation) => {
    expect(issuePaths({ federation })).toContain("federation");
  });
});

describe("public slug", () => {
  it.each([
    ["abc", true],
    ["open-2026", true],
    ["a".repeat(80), true],
    ["", true],
    ["ab", false],
    ["a".repeat(81), false],
    ["Open-2026", false],
    ["open_2026", false],
    ["open 2026", false],
    ["müller-cup", false],
  ])("%j → valid %s", (publicSlug, valid) => {
    expect(ok({ publicSlug })).toBe(valid);
  });
});

describe("contact and staff fields", () => {
  it.each([
    ["turnier@schachverein.de", true],
    ["", true],
    ["no-at-sign", false],
    ["two@@example.org", false],
  ])("email %j → valid %s", (email, valid) => {
    expect(ok({ email })).toBe(valid);
  });

  it("the FIDE event code is capped at 100 characters", () => {
    expect(ok({ fideEventCode: "E".repeat(100) })).toBe(true);
    expect(issuePaths({ fideEventCode: "E".repeat(101) })).toContain("fideEventCode");
  });

  it.each([
    ["EUR", true],
    ["CHF", true],
    ["", false],
    ["X".repeat(10), true],
    ["X".repeat(11), false],
  ])("prize currency %j → valid %s", (prizeCurrency, valid) => {
    expect(ok({ prizeCurrency })).toBe(valid);
  });

  it("the German / English descriptions may be null", () => {
    expect(ok({ descriptionDe: null, descriptionEn: null })).toBe(true);
  });
});

describe("tournament dates", () => {
  it.each([
    ["2026-05-01", true],
    ["2024-02-29", true], // real leap day
    ["2026-05-01T09:30", true], // datetime-local
    ["", true],
    ["31.12.2026", false], // German notation is not a date string
    ["2026-13-01", false],
    ["tomorrow", false],
    ["   ", false],
  ])("dateFrom %j → valid %s", (dateFrom, valid) => {
    expect(ok({ dateFrom })).toBe(valid);
  });

  it("the registration deadline accepts '' and refuses garbage", () => {
    expect(ok({ registrationDeadline: "" })).toBe(true);
    expect(ok({ registrationDeadline: "2026-04-30T18:00" })).toBe(true);
    expect(issuePaths({ registrationDeadline: "Freitag" })).toContain("registrationDeadline");
  });

  it("the age-class cutoff date refuses garbage", () => {
    expect(issuePaths({ cutoffDate: "Stichtag" })).toContain("cutoffDate");
  });

  it("dateTo before dateFrom is refused on the end date (decision D5/1, as the event form)", () => {
    expect(issuePaths({ dateFrom: "2026-05-04", dateTo: "2026-05-03" })).toContain("dateTo");
  });

  it("a one-day tournament (same start and end day) is valid", () => {
    expect(ok({ dateFrom: "2026-05-04", dateTo: "2026-05-04" })).toBe(true);
  });

  it("only one of the two dates set is valid", () => {
    expect(ok({ dateFrom: "2026-05-04", dateTo: "" })).toBe(true);
    expect(ok({ dateFrom: "", dateTo: "2026-05-04" })).toBe(true);
  });
});

describe("enums the arbiter picks from", () => {
  it.each([
    ["timeControlType", "CLASSICAL"],
    ["sortingDisplay", "ELO"],
    ["colorForHome", "RED"],
    ["pairingsAccordingTo", "POINTS"],
    ["fideRatingType", "FIDE_CORRESPONDENCE"],
    ["pairingEngine", "SWISSMANAGER"],
    ["pairingAlgorithm", "LIM"],
    ["accelerationType", "HALF"],
    ["initialColor", "RANDOM"],
    ["resultEntryMode", "ANYONE"],
    ["prizeSplitMethod", "HALF"],
    ["visibility", "PRIVATE"],
    ["koSeedingMethod", "BY_NAME"],
  ])("%s refuses the unknown value %s", (field, value) => {
    expect(issuePaths({ [field]: value })).toContain(field);
  });

  it("enum values are case sensitive ('swiss' is not a type)", () => {
    expect(issuePaths({ type: "swiss" })).toContain("type");
  });

  it("visibility defaults to PUBLISHED when omitted", () => {
    const { visibility: _v, ...rest } = base;
    const r = tournamentFormSchema.safeParse(rest);
    expect(r.success && r.data.visibility).toBe("PUBLISHED");
  });

  it("unknown keys are stripped, not stored", () => {
    const r = parse({ secretColumn: "x" });
    expect(r.success && "secretColumn" in r.data).toBe(false);
  });
});

describe("tournamentConvertTypeSchema", () => {
  it.each(TOURNAMENT_TYPES)("targetType %s is accepted", (targetType) => {
    expect(tournamentConvertTypeSchema.safeParse({ action: "convertType", targetType }).success).toBe(true);
  });

  it("the plain toggle without a target is accepted", () => {
    expect(tournamentConvertTypeSchema.safeParse({ action: "convertType" }).success).toBe(true);
  });

  it.each([
    [{ totalRounds: 0 }, false],
    [{ totalRounds: 99 }, true],
    [{ totalRounds: 100 }, false],
    [{ cutSize: 1 }, false], // a knockout of one is no knockout
    [{ cutSize: 2 }, true],
    [{ cutSize: 500 }, true],
    [{ cutSize: 501 }, false],
    [{ acknowledge: Array.from({ length: 20 }, (_, i) => `A${i}`) }, true],
    [{ acknowledge: Array.from({ length: 21 }, (_, i) => `A${i}`) }, false],
    [{ acknowledge: ["X".repeat(65)] }, false],
  ])("%j → valid %s", (patch, valid) => {
    expect(tournamentConvertTypeSchema.safeParse({ action: "convertType", ...patch }).success).toBe(valid);
  });

  it("another action literal is refused", () => {
    expect(tournamentConvertTypeSchema.safeParse({ action: "convert" }).success).toBe(false);
  });
});
