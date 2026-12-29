import { describe, it, expect } from "vitest";
import {
  tournamentFormSchema,
  tournamentDefaults,
  type TournamentFormValues,
} from "@/lib/validations/tournament";
import { isTeamTournament } from "@/lib/tournament-types";

const ALL_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "SWISS_TEAM",
  "RR_TEAM",
  "WAM",
  "KNOCKOUT",
  "KNOCKOUT_TEAM",
] as const;

/**
 * Mirrors what <TournamentWizard> submits: it starts from tournamentDefaults
 * and overlays the type + the type-specific must-haves the wizard collects.
 * The wizard never touches the advanced fields, so the defaults must already
 * produce a schema-valid tournament for every one of the seven types.
 */
function wizardPayload(type: (typeof ALL_TYPES)[number]): TournamentFormValues {
  const data: TournamentFormValues = {
    ...tournamentDefaults,
    type,
    name: "Test Tournament",
  };
  if (isTeamTournament(type) || type === "WAM") {
    data.boardCount = 4;
  }
  return data;
}

describe("wizard payload validates for every tournament type", () => {
  for (const type of ALL_TYPES) {
    it(`produces a schema-valid tournament for ${type}`, () => {
      const result = tournamentFormSchema.safeParse(wizardPayload(type));
      if (!result.success) {
        throw new Error(
          `${type} failed validation: ${JSON.stringify(result.error.issues, null, 2)}`,
        );
      }
      expect(result.success).toBe(true);
    });
  }

  it("knockout defaults satisfy the bracket/seeding cross-field rule", () => {
    const ko = wizardPayload("KNOCKOUT");
    expect(ko.koBracketFormat).toBeTruthy();
    expect(ko.koSeedingMethod).toBeTruthy();
  });

  it("KNOCKOUT_TEAM is valid with single-elimination (double-elim is forbidden)", () => {
    const data = { ...wizardPayload("KNOCKOUT_TEAM"), koBracketFormat: "SINGLE_ELIMINATION" as const };
    expect(tournamentFormSchema.safeParse(data).success).toBe(true);
  });
});
