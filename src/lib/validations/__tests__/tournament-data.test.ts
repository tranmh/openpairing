import { describe, it, expect } from "vitest";
import { toTournamentDbData, toTournamentUpdateData } from "../tournament-data";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";
import type { TournamentFormValues } from "../tournament";

function makeInput(overrides: Partial<TournamentFormValues> = {}): TournamentFormValues {
  return { ...tournamentDefaults, name: "Test Tournament", ...overrides };
}

/** Parse through Zod then transform — mirrors the real API flow */
function parseAndTransform(overrides: Partial<TournamentFormValues> = {}) {
  const validated = tournamentFormSchema.parse(makeInput(overrides));
  return toTournamentDbData(validated);
}

describe("toTournamentDbData", () => {
  describe("date conversions", () => {
    it("converts dateFrom string to Date object", () => {
      const result = parseAndTransform({ dateFrom: "2026-04-01" });
      expect(result.dateFrom).toBeInstanceOf(Date);
      expect(result.dateFrom!.toISOString()).toContain("2026-04-01");
    });

    it("converts dateTo string to Date object", () => {
      const result = parseAndTransform({ dateTo: "2026-04-05" });
      expect(result.dateTo).toBeInstanceOf(Date);
      expect(result.dateTo!.toISOString()).toContain("2026-04-05");
    });

    it("converts the age-class cutoffDate (Stichtag) to a UTC-midnight Date; empty is NULL", () => {
      const result = parseAndTransform({ cutoffDate: "2026-09-01", ageGroups: "U18,U12" });
      expect(result.cutoffDate!.toISOString()).toBe("2026-09-01T00:00:00.000Z");
      expect(result.ageGroups).toBe("U18,U12");
      expect(parseAndTransform({ cutoffDate: "" }).cutoffDate).toBeNull();
      expect(parseAndTransform().cutoffDate).toBeNull();
    });

    it("rejects an unparseable cutoffDate (400, not a Prisma 500)", () => {
      expect(tournamentFormSchema.safeParse(makeInput({ cutoffDate: "not-a-date" })).success).toBe(false);
    });

    it("a settings PUT that leaves cutoffDate out does not clear it", () => {
      const validated = tournamentFormSchema.parse(makeInput({ cutoffDate: "2026-09-01" }));
      expect(toTournamentUpdateData(validated, { name: "x" })).not.toHaveProperty("cutoffDate");
      expect(toTournamentUpdateData(validated, { cutoffDate: "2026-09-01" }).cutoffDate).toBeInstanceOf(Date);
    });

    it("converts registrationDeadline string to Date object", () => {
      const result = parseAndTransform({ registrationDeadline: "2026-04-07T23:14" });
      expect(result.registrationDeadline).toBeInstanceOf(Date);
      expect(result.registrationDeadline!.toISOString()).toContain("2026-04-07");
    });

    it("converts registrationDeadline with full ISO-8601 string", () => {
      const result = parseAndTransform({ registrationDeadline: "2026-04-07T23:14:00.000Z" });
      expect(result.registrationDeadline).toBeInstanceOf(Date);
      expect(result.registrationDeadline!.toISOString()).toBe("2026-04-07T23:14:00.000Z");
    });

    it("sets dateFrom to null when empty/undefined", () => {
      const result = parseAndTransform({ dateFrom: undefined });
      expect(result.dateFrom).toBeNull();
    });

    it("sets dateTo to null when empty/undefined", () => {
      const result = parseAndTransform({ dateTo: undefined });
      expect(result.dateTo).toBeNull();
    });

    it("sets registrationDeadline to null when empty string", () => {
      const result = parseAndTransform({ registrationDeadline: "" });
      expect(result.registrationDeadline).toBeNull();
    });

    it("sets registrationDeadline to null when undefined", () => {
      const result = parseAndTransform({ registrationDeadline: undefined });
      expect(result.registrationDeadline).toBeNull();
    });
  });

  describe("email normalization", () => {
    it("converts empty email string to null", () => {
      const result = parseAndTransform({ email: "" });
      expect(result.email).toBeNull();
    });

    it("preserves valid email", () => {
      const result = parseAndTransform({ email: "test@example.com" });
      expect(result.email).toBe("test@example.com");
    });

    it("sets email to null when undefined", () => {
      const result = parseAndTransform({});
      expect(result.email).toBeNull();
    });
  });

  describe("publicSlug normalization", () => {
    it("auto-generates publicSlug when empty", () => {
      const result = parseAndTransform({ publicSlug: "" });
      expect(result.publicSlug).toBeTypeOf("string");
      expect(result.publicSlug!.length).toBeGreaterThan(0);
    });

    it("preserves valid publicSlug", () => {
      const result = parseAndTransform({ publicSlug: "my-tournament-2026" });
      expect(result.publicSlug).toBe("my-tournament-2026");
    });

    it("auto-generates publicSlug when undefined", () => {
      const result = parseAndTransform({});
      expect(result.publicSlug).toBeTypeOf("string");
      expect(result.publicSlug!.length).toBeGreaterThan(0);
    });

    // FINDING-08: a settings PUT without the slug must not move the public URL.
    it("on update, an omitted or empty slug keeps the current one", () => {
      const current = { publicSlug: "altbach-ko-2026" };
      const omitted = tournamentFormSchema.parse(makeInput({ publicSlug: undefined }));
      expect(toTournamentDbData(omitted, current).publicSlug).toBe("altbach-ko-2026");
      const empty = tournamentFormSchema.parse(makeInput({ publicSlug: "" }));
      expect(toTournamentDbData(empty, current).publicSlug).toBe("altbach-ko-2026");
    });

    it("on update, a requested slug replaces the current one", () => {
      const validated = tournamentFormSchema.parse(makeInput({ publicSlug: "new-slug" }));
      expect(toTournamentDbData(validated, { publicSlug: "old-slug" }).publicSlug).toBe("new-slug");
    });

    it("on update of a tournament without a slug, one is generated", () => {
      const validated = tournamentFormSchema.parse(makeInput({}));
      expect(toTournamentDbData(validated, { publicSlug: null }).publicSlug).toMatch(/^test-tournament-/);
    });
  });

  describe("pass-through fields", () => {
    it("preserves tournament name", () => {
      const result = parseAndTransform({ name: "Club Championship 2026" });
      expect(result.name).toBe("Club Championship 2026");
    });

    it("preserves tournament type", () => {
      const result = parseAndTransform({ type: "ROUND_ROBIN" });
      expect(result.type).toBe("ROUND_ROBIN");
    });

    it("preserves numeric fields", () => {
      const result = parseAndTransform({ rounds: 9, pointsForBye: 0.5 });
      expect(result.rounds).toBe(9);
      expect(result.pointsForBye).toBe(0.5);
    });

    it("preserves boolean fields", () => {
      const result = parseAndTransform({ ratedFide: true, registrationOpen: true, checkInEnabled: true });
      expect(result.ratedFide).toBe(true);
      expect(result.registrationOpen).toBe(true);
      expect(result.checkInEnabled).toBe(true);
    });
  });

  describe("self-service tournament (the original bug scenario)", () => {
    it("handles a full self-service tournament payload without error", () => {
      const result = parseAndTransform({
        name: "Test Schweizer System mit Self-Service",
        type: "SWISS",
        registrationOpen: true,
        registrationDeadline: "2026-04-07T23:14",
        checkInEnabled: true,
        resultEntryMode: "ARBITER_APPROVE",
        email: "",
        publicSlug: "",
        dateFrom: "2026-04-10",
        dateTo: "2026-04-12",
      });

      expect(result.registrationDeadline).toBeInstanceOf(Date);
      expect(result.dateFrom).toBeInstanceOf(Date);
      expect(result.dateTo).toBeInstanceOf(Date);
      expect(result.email).toBeNull();
      expect(result.publicSlug).toBeTypeOf("string");
      expect(result.registrationOpen).toBe(true);
      expect(result.checkInEnabled).toBe(true);
    });

    it("handles self-service tournament with all dates empty", () => {
      const result = parseAndTransform({
        name: "Quick Tournament",
        registrationOpen: true,
        registrationDeadline: "",
        dateFrom: undefined,
        dateTo: undefined,
      });

      expect(result.registrationDeadline).toBeNull();
      expect(result.dateFrom).toBeNull();
      expect(result.dateTo).toBeNull();
    });
  });
});

describe("tournamentFormSchema KNOCKOUT refinement", () => {
  it("accepts a KNOCKOUT tournament with bracketFormat + seedingMethod set", () => {
    const result = tournamentFormSchema.safeParse(
      makeInput({
        type: "KNOCKOUT",
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
      }),
    );
    expect(result.success).toBe(true);
  });

  it("rejects KNOCKOUT without koBracketFormat", () => {
    const input = makeInput({ type: "KNOCKOUT", koSeedingMethod: "BY_RATING" });
    delete (input as Partial<TournamentFormValues>).koBracketFormat;
    const result = tournamentFormSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "koBracketFormat")).toBe(true);
    }
  });

  it("rejects KNOCKOUT_TEAM without koSeedingMethod", () => {
    const input = makeInput({
      type: "KNOCKOUT_TEAM",
      koBracketFormat: "SINGLE_ELIMINATION",
    });
    delete (input as Partial<TournamentFormValues>).koSeedingMethod;
    const result = tournamentFormSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === "koSeedingMethod")).toBe(true);
    }
  });

  it("does NOT require KO fields for SWISS tournaments", () => {
    const input = makeInput({ type: "SWISS" });
    delete (input as Partial<TournamentFormValues>).koBracketFormat;
    delete (input as Partial<TournamentFormValues>).koSeedingMethod;
    const result = tournamentFormSchema.safeParse(input);
    expect(result.success).toBe(true);
  });
});

describe("tournamentFormSchema koGrandFinalMode (double-elim grand-final variant)", () => {
  it("accepts SINGLE_FINAL on a DOUBLE_ELIMINATION tournament", () => {
    const result = tournamentFormSchema.safeParse(
      makeInput({
        type: "KNOCKOUT",
        koBracketFormat: "DOUBLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
        koGrandFinalMode: "SINGLE_FINAL",
      }),
    );
    expect(result.success).toBe(true);
  });

  it("accepts BRACKET_RESET on a DOUBLE_ELIMINATION tournament", () => {
    const result = tournamentFormSchema.safeParse(
      makeInput({
        type: "KNOCKOUT",
        koBracketFormat: "DOUBLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
        koGrandFinalMode: "BRACKET_RESET",
      }),
    );
    expect(result.success).toBe(true);
  });

  it("rejects an unknown koGrandFinalMode value", () => {
    const result = tournamentFormSchema.safeParse(
      makeInput({
        type: "KNOCKOUT",
        koBracketFormat: "DOUBLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
        // @ts-expect-error — deliberately invalid
        koGrandFinalMode: "TRUE_FINAL",
      }),
    );
    expect(result.success).toBe(false);
  });

  it("is optional — omitting koGrandFinalMode is allowed (NULL = SINGLE_FINAL behavior)", () => {
    const input = makeInput({
      type: "KNOCKOUT",
      koBracketFormat: "DOUBLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
    });
    delete (input as Partial<TournamentFormValues>).koGrandFinalMode;
    const result = tournamentFormSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it("defaults koGrandFinalMode to SINGLE_FINAL in tournamentDefaults", () => {
    expect(tournamentDefaults.koGrandFinalMode).toBe("SINGLE_FINAL");
  });

  it("flows koGrandFinalMode through toTournamentDbData unchanged", () => {
    const result = parseAndTransform({
      type: "KNOCKOUT",
      koBracketFormat: "DOUBLE_ELIMINATION",
      koSeedingMethod: "BY_RATING",
      koGrandFinalMode: "BRACKET_RESET",
    });
    expect(result.koGrandFinalMode).toBe("BRACKET_RESET");
  });

  describe("fideRatingType", () => {
    it("defaults to FIDE_STANDARD in tournamentDefaults", () => {
      expect(tournamentDefaults.fideRatingType).toBe("FIDE_STANDARD");
    });

    it("accepts FIDE_RAPID", () => {
      const result = parseAndTransform({ fideRatingType: "FIDE_RAPID" });
      expect(result.fideRatingType).toBe("FIDE_RAPID");
    });

    it("accepts FIDE_BLITZ", () => {
      const result = parseAndTransform({ fideRatingType: "FIDE_BLITZ" });
      expect(result.fideRatingType).toBe("FIDE_BLITZ");
    });

    it("rejects NATIONAL", () => {
      const result = tournamentFormSchema.safeParse(
        makeInput({ fideRatingType: "NATIONAL" as never }),
      );
      expect(result.success).toBe(false);
    });

    it("rejects DWZ", () => {
      const result = tournamentFormSchema.safeParse(
        makeInput({ fideRatingType: "DWZ" as never }),
      );
      expect(result.success).toBe(false);
    });

    it("defaults to FIDE_STANDARD when omitted from form input", () => {
      const input = makeInput();
      delete (input as Partial<TournamentFormValues>).fideRatingType;
      const result = tournamentFormSchema.parse(input);
      expect(result.fideRatingType).toBe("FIDE_STANDARD");
    });
  });

  describe("federation code", () => {
    it("accepts a valid 3-letter code", () => {
      const result = tournamentFormSchema.safeParse(makeInput({ federation: "GER" }));
      expect(result.success).toBe(true);
      expect(result.success && result.data.federation).toBe("GER");
    });

    it("upper-cases a lowercase code", () => {
      const result = tournamentFormSchema.safeParse(makeInput({ federation: "ger" }));
      expect(result.success).toBe(true);
      expect(result.success && result.data.federation).toBe("GER");
    });

    it("allows an empty string (no federation set)", () => {
      const result = tournamentFormSchema.safeParse(makeInput({ federation: "" }));
      expect(result.success).toBe(true);
    });

    it("allows the field to be omitted entirely", () => {
      const input = makeInput();
      delete (input as Partial<TournamentFormValues>).federation;
      expect(tournamentFormSchema.safeParse(input).success).toBe(true);
    });

    it.each(["C", "GE", "GERM", "G3R", "Germany"])(
      "rejects the malformed value %s",
      (federation) => {
        const result = tournamentFormSchema.safeParse(makeInput({ federation }));
        expect(result.success).toBe(false);
      },
    );
  });
});

/**
 * F-A6 (follow-up of FINDING-08): a settings PUT writes only the fields its
 * body names — an omitted field keeps its value, an explicit null / "" clears.
 */
describe("toTournamentUpdateData", () => {
  const REQUIRED = {
    name: "Open",
    type: "SWISS" as const,
    timeControlType: "STANDARD" as const,
    rounds: 5,
    sortingDisplay: "NAT_THEN_INT_RATING" as const,
    colorForHome: "WHITE" as const,
    pairingsAccordingTo: "GAME_POINTS_1_HALF_0" as const,
    ratedFide: false,
    ratedNational: false,
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
  };
  const update = (body: Record<string, unknown>) =>
    toTournamentUpdateData(tournamentFormSchema.parse(body), body, { publicSlug: "open-2026" });

  it("omitted: no write for the event, the descriptions, the dates, the e-mail, the visibility, the FIDE rating type, the slug", () => {
    const data = update(REQUIRED);
    for (const key of [
      "eventId",
      "descriptionDe",
      "descriptionEn",
      "dateFrom",
      "dateTo",
      "registrationDeadline",
      "email",
      "visibility",
      "fideRatingType",
      "publicSlug",
    ]) {
      expect(data, key).not.toHaveProperty(key);
    }
    expect(data).toMatchObject({ name: "Open", rounds: 5 });
  });

  it("explicit null / empty clears", () => {
    const data = update({ ...REQUIRED, eventId: null, descriptionDe: "", descriptionEn: null, dateFrom: "", email: "" });
    expect(data).toMatchObject({ eventId: null, descriptionDe: null, descriptionEn: null, dateFrom: null, email: null });
    expect(update({ ...REQUIRED, eventId: "" }).eventId).toBeNull();
  });

  it("sent values are written as the create mapper writes them", () => {
    const data = update({ ...REQUIRED, eventId: "e1", visibility: "DRAFT", descriptionDe: "<p>Hallo</p>", dateFrom: "2026-04-01" });
    expect(data).toMatchObject({ eventId: "e1", visibility: "DRAFT", descriptionDe: "<p>Hallo</p>" });
    expect(data.dateFrom).toBeInstanceOf(Date);
  });

  it("a sent empty slug keeps the current one (FINDING-08)", () => {
    expect(update({ ...REQUIRED, publicSlug: "" }).publicSlug).toBe("open-2026");
  });
});

describe("online play settings (docs/plans/online-play.md)", () => {
  it("the create data carries the four settings", () => {
    const result = parseAndTransform({ onlinePlay: true, onlineBaseMinutes: 5, onlineIncrementSeconds: 3, onlineChatEnabled: false });
    expect(result).toMatchObject({ onlinePlay: true, onlineBaseMinutes: 5, onlineIncrementSeconds: 3, onlineChatEnabled: false });
  });

  it("an update writes only the online fields the body names", () => {
    const validated = tournamentFormSchema.parse(makeInput({ onlineChatEnabled: false }));
    const data = toTournamentUpdateData(validated, { name: "x", onlineChatEnabled: false });
    expect(data.onlineChatEnabled).toBe(false);
    expect(data).not.toHaveProperty("onlinePlay");
    expect(data).not.toHaveProperty("onlineBaseMinutes");
    expect(data).not.toHaveProperty("onlineIncrementSeconds");
  });
});
