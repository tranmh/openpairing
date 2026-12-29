// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

/**
 * Team leagues, review finding 13: the division settings (level, promotion /
 * relegation places, parent, struck-matches threshold) are team-only fields;
 * switching the create form to an individual type clears them, so the
 * schema's refine never refuses a field the form no longer shows.
 */
vi.mock("sonner", async () => (await import("@/test/dom/mocks")).sonnerModule());
vi.mock("next/navigation", async () => (await import("@/test/dom/mocks")).navigationModule());
vi.mock("next-intl", async () => (await import("@/test/dom/mocks")).intlModule());
vi.mock("@/components/tournament/event-search-field", () => ({ EventSearchField: () => null }));

import { renderDom, screen } from "@/test/dom";
import { GeneralBasicsSection } from "../../general-basics-section";
import {
  divisionFieldsClearedFor,
  tournamentDefaults,
  tournamentFormSchema,
  type TournamentFormValues,
} from "@/lib/validations/tournament";

const division = { leagueLevel: 2, promotionSlots: 1, relegationSlots: 2, parentDivisionId: "ol", leagueStrikeWithdrawnPercent: 50 };

describe("division fields on a type switch", () => {
  it("an individual type clears them, a team type keeps them", () => {
    expect(divisionFieldsClearedFor("RR_TEAM")).toEqual({});
    expect(divisionFieldsClearedFor("SWISS")).toEqual({
      leagueLevel: null,
      promotionSlots: null,
      relegationSlots: null,
      parentDivisionId: null,
      leagueStrikeWithdrawnPercent: null,
      // Phase 2b: the regulation options (off = null / false).
      leagueMatchPointsWin: null,
      leagueMatchPointsDraw: null,
      leagueMatchPointsLoss: null,
      leagueMatchPointsForfeitLoss: null,
      leagueOutcomeHalfBoards: false,
      leagueWithdrawnLast: false,
      leagueForfeitDeduction: false,
      leagueDeductionTitle: false,
      promotionPlayoff: false,
      relegationPlayoff: false,
      targetSize: null,
      playoffDivisionId: null,
      // League WTO port, phase 1: the relegation maximum.
      relegationMax: null,
      // Phase 3: the schedule options and postponement rules (their defaults).
      scheduleSwapHomeAway: false,
      scheduleLastRounds: "standard",
      scheduleReturnLeg: "fide",
      postponeOnlyEarlier: false,
      postponeNoticeDays: null,
      // Phase 4: league mode and its lineup rules.
      leagueLineups: false,
      leagueLineupRules: null,
      // Phase 5: the captain report settings (their defaults).
      leagueReportEntrySide: "EITHER",
      // League WTO port, phase 1: the report mode and the squad-list rules (their defaults).
      leagueReportMode: "DIRECT",
      leagueSquadRules: null,
      leagueStatsMinGames: null,
      leagueEntryWindowHours: null,
      leagueReleaseLineups: false,
      leagueReleaseResults: true,
    });
    const switched = { ...tournamentDefaults, name: "Open", ...division, type: "SWISS" as const };
    expect(tournamentFormSchema.safeParse(switched).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...switched, ...divisionFieldsClearedFor("SWISS") }).success).toBe(true);
  });

  it("the create form's type chip writes the cleared fields", async () => {
    const setValue = vi.fn();
    const values = { ...tournamentDefaults, ...division, type: "RR_TEAM" } as TournamentFormValues;
    const { user } = renderDom(
      <GeneralBasicsSection
        values={values}
        setValue={setValue as never}
        register={((name: string) => ({ name, onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() })) as never}
        errors={{}}
        mode="create"
        readOnly={false}
        tournamentType="RR_TEAM"
        isTeam
        isWam={false}
        isKnockout={false}
        rrAuto
      />,
    );
    await user.click(screen.getByRole("button", { name: "tournamentType.SWISS" }));
    expect(setValue).toHaveBeenCalledWith("type", "SWISS");
    for (const field of Object.keys(division)) expect(setValue).toHaveBeenCalledWith(field, null);

    setValue.mockClear();
    await user.click(screen.getByRole("button", { name: "tournamentType.SWISS_TEAM" }));
    expect(setValue.mock.calls.some(([f]) => f === "leagueLevel")).toBe(false);
  });
});
