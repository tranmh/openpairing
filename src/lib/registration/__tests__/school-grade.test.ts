import { describe, it, expect } from "vitest";
import { registrationFormSchema } from "@/lib/validations/registration";
import { teamRegistrationPlayerSchema } from "@/lib/validations/team-registration";
import { buildApprovedPlayerData, parseRegistrationPlayerData } from "../approve-player";
import { GRADE_REQUIRED, gradeForTournament, requireSchoolGrade, withSchoolGrade } from "../school-grade";

/** F-B1 (altbach-day follow-up): the school grade of a public registration. */

const envelope = {
  userId: null,
  registrant: null,
  preferredLocale: "de",
  acceptedRulesVersion: null,
  acceptedPrivacyVersion: null,
  photoConsent: false,
  profileConsent: false,
};
const ctx = {
  tournamentId: "t-1",
  defaultFeeStatus: "PAID" as const,
  startingRank: 1,
  roundsExist: false,
  email: "pupil@example.com",
};

describe("F-B1: the registration schemas keep the grade", () => {
  it("the individual form keeps klassenstufe (trimmed) instead of stripping it", () => {
    expect(registrationFormSchema.parse({ name: "Pupil", klassenstufe: " 5a " }).klassenstufe).toBe("5a");
  });

  it("the team roster player inherits it", () => {
    expect(teamRegistrationPlayerSchema.parse({ name: "Pupil", klassenstufe: "7" }).klassenstufe).toBe("7");
  });

  it("an over-long grade is refused like any other malformed field", () => {
    expect(registrationFormSchema.safeParse({ name: "Pupil", klassenstufe: "x".repeat(21) }).success).toBe(false);
  });

  it("the approval's re-parse of the stored playerData keeps it", () => {
    expect(parseRegistrationPlayerData("reg-1", { name: "Pupil", klassenstufe: "9b" }).klassenstufe).toBe("9b");
  });
});

describe("F-B1: approval carries the grade into Player.klassenstufe", () => {
  it("sets klassenstufe from playerData", () => {
    const data = buildApprovedPlayerData({ name: "Pupil", ratingNational: 0, ratingInternational: 0, klassenstufe: "6" }, envelope, null, ctx);
    expect(data.klassenstufe).toBe("6");
  });

  it("leaves it unset when the registration has none", () => {
    const data = buildApprovedPlayerData({ name: "Adult", ratingNational: 0, ratingInternational: 0 }, envelope, null, ctx);
    expect(data.klassenstufe).toBeUndefined();
  });
});

describe("F-B1: school-grade helpers", () => {
  it("gradeForTournament keeps a trimmed grade for a school tournament only", () => {
    expect(gradeForTournament(" 5a ", true)).toBe("5a");
    expect(gradeForTournament("  ", true)).toBeUndefined();
    expect(gradeForTournament(undefined, true)).toBeUndefined();
    expect(gradeForTournament("5a", false)).toBeUndefined();
  });

  it("withSchoolGrade drops the key outside a school tournament and keeps the rest", () => {
    expect(withSchoolGrade({ name: "A", klassenstufe: "5" }, false)).toEqual({ name: "A" });
    expect(withSchoolGrade({ name: "A", klassenstufe: " 5 " }, true)).toEqual({ name: "A", klassenstufe: "5" });
    expect(withSchoolGrade({ name: "A" }, true)).toEqual({ name: "A" });
  });

  it("requireSchoolGrade makes the grade required on the public forms", () => {
    const schema = registrationFormSchema.superRefine(requireSchoolGrade);
    const missing = schema.safeParse({ name: "Pupil" });
    expect(missing.success).toBe(false);
    expect(missing.error?.issues).toEqual([
      expect.objectContaining({ path: ["klassenstufe"], message: GRADE_REQUIRED }),
    ]);
    expect(schema.safeParse({ name: "Pupil", klassenstufe: "   " }).success).toBe(false);
    expect(schema.safeParse({ name: "Pupil", klassenstufe: "5a" }).success).toBe(true);
  });
});
