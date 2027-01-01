import { describe, expect, it } from "vitest";
import { tournamentDefaults, type TournamentFormValues } from "@/lib/validations/tournament";
import { NO_STAGES, planFor, rulesWithIds, stageBody, wizardIssues, type StagePlan, type WizardStage } from "../stage-plan";

const values = (v: Partial<TournamentFormValues> = {}): TournamentFormValues => ({ ...tournamentDefaults, name: "Open", ...v });
const stage = (key: string, s: Partial<WizardStage> = {}): WizardStage => ({ key, name: key.toUpperCase(), type: "KNOCKOUT", doubleElimination: false, rounds: 5, ...s });
/** 20 players: places 1–8 knockout, 9 to the end a Swiss. */
const twoFinals: StagePlan = {
  ...NO_STAGES,
  stages: [stage("a"), stage("b", { type: "SWISS" })],
  rules: [{ from: 1, to: 8, targetId: "a" }, { from: 9, to: null, targetId: "b" }],
};
const keys = (v: TournamentFormValues, plan: StagePlan, expected: number | null = null) => wizardIssues(v, plan, expected).map((i) => i.key);

describe("wizardIssues", () => {
  it("has nothing to say about a simple tournament or two finals that fit", () => {
    expect(wizardIssues(values(), NO_STAGES, null)).toEqual([]);
    expect(wizardIssues(values(), twoFinals, 20)).toEqual([]);
  });

  it("refuses what cannot be created: no name, a place twice, a range without an end, too many groups", () => {
    expect(wizardIssues(values(), { ...twoFinals, stages: [stage("a", { name: " " }), stage("b")] }, 20)).toEqual([{ step: "type", key: "stageName", blocking: true }]);
    expect(wizardIssues(values(), { ...twoFinals, rules: [{ from: 1, to: 8, targetId: "a" }, { from: 7, to: null, targetId: "b" }] }, 20)).toEqual([
      { step: "type", key: "overlap", blocking: true, params: { places: "7–8" } },
    ]);
    expect(keys(values(), { ...twoFinals, rules: [{ from: 0, to: 8, targetId: "a" }, { from: 9, to: null, targetId: "b" }] })).toEqual(["ruleRange"]);
    expect(keys(values(), { ...NO_STAGES, groups: 27 })).toEqual(["groupRange"]);
  });

  it("warns without blocking: a final nobody gets to, more rounds than opponents, tiny groups", () => {
    expect(wizardIssues(values(), { ...twoFinals, rules: [twoFinals.rules[0]] }, 20)).toEqual([{ step: "type", key: "stageUnused", blocking: false, params: { stage: "B" } }]);
    expect(wizardIssues(values({ rounds: 9 }), NO_STAGES, 8)).toEqual([{ step: "type", key: "tooManyRounds", blocking: false, params: { players: 8, max: 7, rounds: 9 } }]);
    // An odd field: everybody meets everybody in as many rounds as players.
    expect(keys(values({ rounds: 9 }), NO_STAGES, 9)).toEqual([]);
    expect(keys(values({ rounds: 5 }), { ...NO_STAGES, groups: 4 }, 20)).toEqual([]);
    expect(keys(values({ rounds: 6 }), { ...NO_STAGES, groups: 4 }, 20)).toEqual(["tooManyRounds"]);
    expect(keys(values(), { ...NO_STAGES, groups: 4 }, 7)).toEqual(["groupsTooSmall"]);
  });

  it("checks the registration against the rules and the start, only while it is open", () => {
    const registration = { registrationOpen: true, registrationMaxPlayers: 8, registrationDeadline: "2027-05-02", dateFrom: "2027-05-01" };
    expect(keys(values(registration), twoFinals)).toEqual(["maxBelowPlaces", "deadlineAfterStart"]);
    expect(keys(values({ ...registration, registrationOpen: false }), twoFinals)).toEqual([]);
    expect(keys(values({ ...registration, registrationMaxPlayers: 20, registrationDeadline: "2027-05-01" }), twoFinals)).toEqual([]);
  });
});

describe("the plan that is sent", () => {
  it("drops what the chosen mode does not have", () => {
    expect(planFor(values({ type: "KNOCKOUT", isMatch: true }), twoFinals)).toEqual(NO_STAGES);
    expect(planFor(values({ type: "SWISS_TEAM" }), { ...twoFinals, groups: 3 })).toMatchObject({ groups: 1, stages: [], rules: [] });
    expect(planFor(values({ type: "ROUND_ROBIN", rrMode: "manual" }), { ...twoFinals, groups: 3 }).groups).toBe(1);
  });

  it("names rounds only where the arbiter sets them, and puts the real ids into the rules", () => {
    expect(stageBody(stage("a", { doubleElimination: true }))).toEqual({ name: "A", type: "KNOCKOUT", doubleElimination: true });
    expect(stageBody(stage("b", { type: "SWISS" }))).toEqual({ name: "B", type: "SWISS", rounds: 5 });
    expect(rulesWithIds(twoFinals.rules, new Map([["a", "id-1"]]))).toEqual([{ from: 1, to: 8, targetId: "id-1" }]);
  });
});
