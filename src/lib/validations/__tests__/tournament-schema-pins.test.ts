import { describe, it, expect } from "vitest";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";

const base = { ...tournamentDefaults, name: "Test Open" };

function issuePaths(input: Record<string, unknown>): string[] {
  const result = tournamentFormSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => i.path.join("."));
}

describe("tournamentFormSchema — all seven tournament types", () => {
  it("accepts every non-KO type with the plain defaults", () => {
    for (const type of ["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"]) {
      expect(tournamentFormSchema.safeParse({ ...base, type }).success).toBe(true);
    }
  });

  it("accepts KNOCKOUT and KNOCKOUT_TEAM when bracket format + seeding are set", () => {
    for (const type of ["KNOCKOUT", "KNOCKOUT_TEAM"]) {
      const result = tournamentFormSchema.safeParse({
        ...base,
        type,
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
      });
      expect(result.success).toBe(true);
    }
  });

  it("rejects unknown and lowercase types", () => {
    expect(tournamentFormSchema.safeParse({ ...base, type: "SCHEVENINGEN" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, type: "swiss" }).success).toBe(false);
  });
});

describe("tournamentFormSchema — KO superRefine", () => {
  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])(
    "%s without bracket format and seeding raises issues on BOTH fields",
    (type) => {
      const paths = issuePaths({
        ...base,
        type,
        koBracketFormat: undefined,
        koSeedingMethod: undefined,
      });
      expect(paths).toContain("koBracketFormat");
      expect(paths).toContain("koSeedingMethod");
    },
  );

  it("non-KO types do not require the KO fields", () => {
    const result = tournamentFormSchema.safeParse({
      ...base,
      type: "SWISS",
      koBracketFormat: undefined,
      koSeedingMethod: undefined,
    });
    expect(result.success).toBe(true);
  });

  it("pins koGamesPerMatch 1..6 and the KO tiebreak time-string caps", () => {
    const ko = { ...base, type: "KNOCKOUT" };
    expect(tournamentFormSchema.safeParse({ ...ko, koGamesPerMatch: 6 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...ko, koGamesPerMatch: 7 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...ko, koGamesPerMatch: 0 }).success).toBe(false);
    expect(
      tournamentFormSchema.safeParse({ ...ko, koTiebreakRapidTime: "x".repeat(32) }).success,
    ).toBe(true);
    expect(
      tournamentFormSchema.safeParse({ ...ko, koTiebreakRapidTime: "x".repeat(33) }).success,
    ).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...ko, koTiebreakBlitzTime: "" }).success).toBe(false);
  });
});

describe("tournamentFormSchema — Vereinsschutz threshold rules", () => {
  it("rejects thresholds when clubProtection is off, with issues on the threshold fields", () => {
    const paths = issuePaths({
      ...base,
      clubProtection: false,
      clubProtectionUntilRound: 3,
      clubProtectionMinScore: 2,
    });
    expect(paths).toContain("clubProtectionUntilRound");
    expect(paths).toContain("clubProtectionMinScore");
  });

  it("treats omitted clubProtection like false (thresholds rejected)", () => {
    const { clubProtection: _cp, ...rest } = base;
    expect(
      tournamentFormSchema.safeParse({ ...rest, clubProtectionUntilRound: 3 }).success,
    ).toBe(false);
  });

  it("allows null thresholds regardless of the flag (NULL = no limit)", () => {
    expect(
      tournamentFormSchema.safeParse({
        ...base,
        clubProtection: false,
        clubProtectionUntilRound: null,
        clubProtectionMinScore: null,
      }).success,
    ).toBe(true);
  });

  it("pins clubProtectionUntilRound 1..99 and non-negative min score", () => {
    const on = { ...base, clubProtection: true };
    expect(tournamentFormSchema.safeParse({ ...on, clubProtectionUntilRound: 99 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...on, clubProtectionUntilRound: 100 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...on, clubProtectionUntilRound: 0 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...on, clubProtectionMinScore: 0 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...on, clubProtectionMinScore: 2.5 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...on, clubProtectionMinScore: -0.5 }).success).toBe(false);
  });
});

describe("tournamentFormSchema — unratedHandling BLANKET_DEFAULT rule", () => {
  it("requires a default rating when the policy is BLANKET_DEFAULT", () => {
    const paths = issuePaths({
      ...base,
      unratedHandling: "BLANKET_DEFAULT",
      unratedDefaultRating: null,
    });
    expect(paths).toContain("unratedDefaultRating");
  });

  it("accepts BLANKET_DEFAULT with a rating in 100..3500 (boundaries pinned)", () => {
    const bd = { ...base, unratedHandling: "BLANKET_DEFAULT" };
    expect(
      tournamentFormSchema.safeParse({ ...bd, unratedDefaultRating: 100 }).success,
    ).toBe(true);
    expect(
      tournamentFormSchema.safeParse({ ...bd, unratedDefaultRating: 3500 }).success,
    ).toBe(true);
    expect(
      tournamentFormSchema.safeParse({ ...bd, unratedDefaultRating: 99 }).success,
    ).toBe(false);
    expect(
      tournamentFormSchema.safeParse({ ...bd, unratedDefaultRating: 3501 }).success,
    ).toBe(false);
  });

  it("other policies tolerate a null/omitted default rating", () => {
    expect(
      tournamentFormSchema.safeParse({
        ...base,
        unratedHandling: "SORT_TO_END",
        unratedDefaultRating: null,
      }).success,
    ).toBe(true);
  });
});

describe("tournamentFormSchema — federation transform", () => {
  it("trims and upper-cases a valid 3-letter code", () => {
    expect(tournamentFormSchema.parse({ ...base, federation: "ger" }).federation).toBe("GER");
    expect(tournamentFormSchema.parse({ ...base, federation: " GER " }).federation).toBe("GER");
  });

  it("allows empty string (unset) and rejects non-3-letter values", () => {
    expect(tournamentFormSchema.parse({ ...base, federation: "" }).federation).toBe("");
    expect(tournamentFormSchema.safeParse({ ...base, federation: "GERM" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, federation: "GE" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, federation: "G3R" }).success).toBe(false);
  });
});

describe("tournamentFormSchema — numeric and slug boundaries", () => {
  it("rounds 1..99 (int)", () => {
    expect(tournamentFormSchema.safeParse({ ...base, rounds: 1 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, rounds: 99 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, rounds: 0 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, rounds: 100 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, rounds: 7.5 }).success).toBe(false);
  });

  it("pointsForBye / pointsForRequestedBye bounded 0..1, fractions allowed", () => {
    expect(tournamentFormSchema.safeParse({ ...base, pointsForBye: 0 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, pointsForBye: 1 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, pointsForBye: 0.5 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, pointsForBye: 1.5 }).success).toBe(false);
    expect(
      tournamentFormSchema.safeParse({ ...base, pointsForRequestedBye: -0.5 }).success,
    ).toBe(false);
  });

  it("replays: any whole number from 1 (technical bound 1000)", () => {
    expect(tournamentFormSchema.safeParse({ ...base, replays: 10 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, replays: 1001 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, replays: 0 }).success).toBe(false);
  });

  it("publicSlug 3..80 chars, lowercase set, empty allowed", () => {
    expect(tournamentFormSchema.safeParse({ ...base, publicSlug: "ab" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, publicSlug: "abc" }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, publicSlug: "a".repeat(81) }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, publicSlug: "Open" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...base, publicSlug: "" }).success).toBe(true);
  });

  it("email: valid, empty or omitted; garbage rejected", () => {
    expect(tournamentFormSchema.safeParse({ ...base, email: "a@b.example" }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, email: "" }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...base, email: "nope" }).success).toBe(false);
  });

  it("unicode tournament names accepted (umlauts, CJK, RTL)", () => {
    for (const name of ["Zürcher Weihnachtsopen", "東京オープン", "بطولة الشطرنج"]) {
      expect(tournamentFormSchema.safeParse({ ...base, name }).success).toBe(true);
    }
  });
});

describe("tournamentDefaults", () => {
  it("parses cleanly once a name is provided (defaults satisfy every rule)", () => {
    const result = tournamentFormSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it("value-pins the load-bearing defaults", () => {
    expect(tournamentDefaults.type).toBe("SWISS");
    expect(tournamentDefaults.rounds).toBe(7);
    expect(tournamentDefaults.pointsForBye).toBe(1);
    expect(tournamentDefaults.pointsForRequestedBye).toBe(0.5);
    expect(tournamentDefaults.pairingsAccordingTo).toBe("GAME_POINTS_1_HALF_0");
    expect(tournamentDefaults.sortingDisplay).toBe("NAT_THEN_INT_RATING");
    expect(tournamentDefaults.pairingEngine).toBe("BBP_PAIRINGS");
    expect(tournamentDefaults.prizeSplitMethod).toBe("HORT"); // RISK-013 default (batch 09)
    expect(tournamentDefaults.koTiebreakPolicy).toBe("BLITZ_ARMAGEDDON");
    expect(tournamentDefaults.unratedHandling).toBe("ESTIMATE_REQUIRED");
    expect(tournamentDefaults.autoBackup).toBe(true);
    expect(tournamentDefaults.registrationOpen).toBe(true);
  });

  it("prizeSplitMethod accepts all three methods (batch 09 deferral closed)", () => {
    for (const method of ["HORT", "NO_SPLIT", "EQUAL_SPLIT"]) {
      expect(
        tournamentFormSchema.safeParse({ ...base, prizeSplitMethod: method }).success,
      ).toBe(true);
    }
    expect(
      tournamentFormSchema.safeParse({ ...base, prizeSplitMethod: "PROPORTIONAL" }).success,
    ).toBe(false);
  });
});
