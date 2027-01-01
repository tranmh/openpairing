/**
 * Arbiter view of the stage builder (multi-stage pipelines), the event form,
 * registrations the arbiter approves, and the partial settings PUT.
 */
import { describe, expect, it } from "vitest";
import {
  stageBuilderSchema,
  stageCloseSchema,
  stageConfigSchema,
  stageCreateSchema,
  stageUpdateSchema,
  transitionRuleSchema,
  validatePipeline,
  type PipelineStageInput,
  type TransitionRule,
} from "../stage";
import { eventDefaults, eventFormSchema } from "../event";
import {
  bulkRegistrationActionSchema,
  bulkRegistrationSchema,
  registrationDefaults,
  registrationFormSchema,
} from "../registration";
import { teamRegistrationSchema } from "../team-registration";
import { parseTournamentSettingsUpdate } from "../tournament-settings";
import { tournamentDefaults } from "../tournament";

const topK = (k: number, extra: Partial<TransitionRule> = {}): TransitionRule => ({
  kind: "TOP_K",
  k,
  seeding: "PRESERVE_RANK",
  tieAtCut: "TIEBREAK",
  ...extra,
});
const keys = (stages: PipelineStageInput[], facts = {}) => validatePipeline(stages, facts).map((i) => i.messageKey);

describe("stage config per pairing system", () => {
  it.each([
    [{ pairingSystem: "SWISS" }, true],
    [{ pairingSystem: "SWISS", pairingEngine: "JAVAFO", pairingAlgorithm: "BURSTEIN" }, true],
    [{ pairingSystem: "SWISS_TEAM", accelerationType: "BAKU" }, true],
    [{ pairingSystem: "ROUND_ROBIN", groupCount: 2 }, true],
    [{ pairingSystem: "ROUND_ROBIN", groupCount: 26 }, true],
    [{ pairingSystem: "ROUND_ROBIN", groupCount: 1 }, false], // one group is a plain round robin
    [{ pairingSystem: "RR_TEAM", groupCount: 27 }, false], // no letter after Z
    [{ pairingSystem: "SWISS", groupCount: 2 }, true], // a Swiss in groups
    [{ pairingSystem: "SWISS", groupCount: 1 }, false],
    [{ pairingSystem: "SWISS_TEAM", groupCount: 2 }, false], // teams: divisions of their own
    [{ pairingSystem: "KNOCKOUT", bracketFormat: "DOUBLE_ELIMINATION", grandFinalMode: "BRACKET_RESET" }, true],
    [{ pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION", grandFinalMode: "SINGLE_FINAL" }, false],
    [{ pairingSystem: "KNOCKOUT" }, false], // bracket format required
    [{ pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION", thirdPlaceMatch: true }, true],
    [{ pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "DOUBLE_ELIMINATION" }, false],
    [{ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" }, true],
    [{ pairingSystem: "PLACEMENT_BRACKET" }, false], // explicit choice required
    [{ pairingSystem: "WAM" }, true],
    [{ pairingSystem: "WAM", groupCount: 2 }, false], // WAM groups are drawn, not authored
    [{ pairingSystem: "SCHEVENINGEN" }, false],
    [{}, false], // a legacy {} config is not a valid authored config
  ])("%j → valid %s", (config, valid) => {
    expect(stageConfigSchema.safeParse(config).success).toBe(valid);
  });
});

describe("transition rule", () => {
  it.each([
    [topK(8), true],
    [{ kind: "TOP_K", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" }, false], // k missing
    [{ kind: "ALL", seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" }, true],
    [{ kind: "ALL", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" }, false],
    [topK(0), false],
    [topK(2.5), false],
    [topK(4, { seeding: "SEEDING_MAP" }), false], // map missing
    [topK(4, { seeding: "SEEDING_MAP", seedingMap: [] }), false],
    [topK(2, { seeding: "SEEDING_MAP", seedingMap: [[1, 2], [2, 1]] }), true],
    [topK(2, { seedingMap: [[1, 1]] }), false], // map without SEEDING_MAP
    [topK(2, { seeding: "SEEDING_MAP", seedingMap: [[0, 1]] }), false],
    [{ ...topK(4), extra: true }, false], // strict
  ])("%j → valid %s", (rule, valid) => {
    expect(transitionRuleSchema.safeParse(rule).success).toBe(valid);
  });
});

describe("stage create / update / builder", () => {
  const create = (patch: Record<string, unknown>) =>
    stageCreateSchema.safeParse({ name: "Vorrunde", config: { pairingSystem: "SWISS" }, transitionRule: null, ...patch });

  it.each([
    [{ rounds: 0 }, true], // derived
    [{ rounds: 99 }, true],
    [{ rounds: 100 }, true], // a round robin of many cycles
    [{ rounds: 10_000 }, false],
    [{ rounds: -1 }, false],
    [{ name: "   " }, false],
    [{ name: "x".repeat(200) }, true],
    [{ name: "x".repeat(201) }, false],
    [{ transitionRule: undefined }, false], // null must be explicit
    [{ isPlayoff: true }, false], // not authorable
  ])("create %j → valid %s", (patch, valid) => {
    expect(create(patch).success).toBe(valid);
  });

  it("create defaults rounds to 0 and trims the name", () => {
    const r = create({ name: "  Finale " });
    expect(r.success && [r.data.rounds, r.data.name]).toEqual([0, "Finale"]);
  });

  it("an empty update is valid; an unknown key is not", () => {
    expect(stageUpdateSchema.safeParse({}).success).toBe(true);
    expect(stageUpdateSchema.safeParse({ index: 2 }).success).toBe(false);
  });

  it("the builder takes 1..8 stages", () => {
    const draft = (i: number) => ({
      key: `k${i}`,
      name: `S${i}`,
      rounds: 0,
      config: { pairingSystem: "SWISS" },
      transitionRule: null,
    });
    expect(stageBuilderSchema.safeParse({ stages: [] }).success).toBe(false);
    expect(stageBuilderSchema.safeParse({ stages: Array.from({ length: 8 }, (_, i) => draft(i)) }).success).toBe(true);
    expect(stageBuilderSchema.safeParse({ stages: Array.from({ length: 9 }, (_, i) => draft(i)) }).success).toBe(false);
  });

  it.each([
    [{ previewHash: "abc" }, true],
    [{ previewHash: "  " }, false],
    [{ previewHash: "h", confirmedQualifierIds: [] }, false],
    [{ previewHash: "h", manualSeedOverrides: [{ entrantId: "p", seed: 0 }] }, false],
    [{ previewHash: "h", manualSeedOverrides: [{ entrantId: "p", seed: 500 }] }, true],
    [{ previewHash: "h", manualSeedOverrides: [{ entrantId: "p", seed: 501 }] }, false],
  ])("stage close %j → valid %s", (body, valid) => {
    expect(stageCloseSchema.safeParse(body).success).toBe(valid);
  });
});

describe("validatePipeline: what an arbiter may chain", () => {
  it("an empty pipeline is refused", () => {
    expect(keys([])).toEqual(["pipelineEmpty"]);
  });

  it("Swiss → top 8 → knockout is clean", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      ]),
    ).toEqual([]);
  });

  it("a knockout takes a field that is not a power of two (byes for the top seeds)", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(6) },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      ]),
    ).toEqual([]);
  });

  it("a REJECT placement bracket refuses a cut of 6 but takes 8", () => {
    const pipe = (k: number): PipelineStageInput[] => [
      { index: 0, pairingSystem: "SWISS", transitionRule: topK(k) },
      { index: 1, pairingSystem: "PLACEMENT_BRACKET", transitionRule: null, nonPow2: "REJECT" },
    ];
    expect(keys(pipe(6))).toEqual(["entryNotPowerOfTwo"]);
    expect(keys(pipe(8))).toEqual([]);
  });

  it("ALL_ADVANCE at the cut leaves the field size to the close", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(6, { tieAtCut: "ALL_ADVANCE" }) },
        { index: 1, pairingSystem: "PLACEMENT_BRACKET", transitionRule: null, nonPow2: "REJECT" },
      ]),
    ).toEqual([]);
  });

  it("a cut of one qualifier is refused for a whole field", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(1) },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      ]),
    ).toContain("kTooSmall");
  });

  it("group winners only (k = 1 per group over 4 groups) is a real cut", () => {
    expect(
      keys([
        {
          index: 0,
          pairingSystem: "ROUND_ROBIN",
          groupCount: 4,
          transitionRule: { kind: "TOP_K_PER_GROUP", k: 1, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
        },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      ]),
    ).toEqual([]);
  });

  it("a whole-field cut over a grouped stage is refused (would advance group A only)", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "ROUND_ROBIN", groupCount: 2, transitionRule: topK(4) },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      ]),
    ).toContain("groupedStageNeedsPerGroupCut");
  });

  it("a per-group cut and snake seeding without groups are refused", () => {
    const k = keys([
      {
        index: 0,
        pairingSystem: "SWISS",
        transitionRule: { kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
      },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ]);
    expect(k).toEqual(expect.arrayContaining(["topKPerGroupRequiresGroups", "groupsRequired"]));
  });

  it("individual → team stage is refused; Swiss team → team knockout is fine", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(4) },
        { index: 1, pairingSystem: "KNOCKOUT_TEAM", transitionRule: null },
      ]),
    ).toContain("teamIndividualMixForbidden");
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS_TEAM", transitionRule: topK(4) },
        { index: 1, pairingSystem: "KNOCKOUT_TEAM", transitionRule: null },
      ]),
    ).toEqual([]);
  });

  it("a team stage feeding a placement bracket says why", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS_TEAM", transitionRule: topK(4) },
        { index: 1, pairingSystem: "PLACEMENT_BRACKET", transitionRule: null, nonPow2: "BYES" },
      ]),
    ).toContain("teamPlacementNotSupported");
  });

  it("a non-terminal stage without a rule is refused; the terminal one may carry an inert rule", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: null },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: topK(2) },
      ]),
    ).toEqual(["nonTerminalMissingTransitionRule"]);
  });

  it("stages are validated in index order, not array order", () => {
    expect(
      keys([
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(8) },
      ]),
    ).toEqual([]);
  });

  it("WAM is stage 0 only and may feed one knockout", () => {
    expect(
      keys([
        { index: 0, pairingSystem: "WAM", transitionRule: { kind: "TOP_K_PER_GROUP", k: 2, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" } },
        { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
      ]),
    ).toEqual([]);
    expect(
      keys([
        { index: 0, pairingSystem: "SWISS", transitionRule: topK(4) },
        { index: 1, pairingSystem: "WAM", transitionRule: null },
      ]),
    ).toContain("wamNotAllowed");
    expect(
      keys([
        { index: 0, pairingSystem: "WAM", transitionRule: topK(4) },
        { index: 1, pairingSystem: "SWISS", transitionRule: null },
      ]),
    ).toContain("wamNotAllowed");
  });

  it("a WAM cut larger than its smallest drawn group is refused", () => {
    const pipe: PipelineStageInput[] = [
      { index: 0, pairingSystem: "WAM", transitionRule: { kind: "TOP_K_PER_GROUP", k: 4, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" } },
      { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
    ];
    expect(keys(pipe, { wamCutGroups: [6, 3] })).toContain("kExceedsGroup");
    expect(keys(pipe, { wamCutGroups: [6, 4] })).toEqual([]);
  });

  it("a WAM drawn as one group: a per-group k of 1 is a single qualifier and refused", () => {
    expect(
      keys(
        [
          { index: 0, pairingSystem: "WAM", transitionRule: { kind: "TOP_K_PER_GROUP", k: 1, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" } },
          { index: 1, pairingSystem: "KNOCKOUT", transitionRule: null },
        ],
        { wamCutGroups: [8] },
      ),
    ).toContain("kTooSmall");
  });
});

describe("event form", () => {
  const ev = (patch: Record<string, unknown>) => eventFormSchema.safeParse({ ...eventDefaults, name: "Schachfestival", ...patch });

  it("the defaults validate once named", () => {
    expect(ev({}).success).toBe(true);
    expect(eventFormSchema.safeParse(eventDefaults).success).toBe(false);
  });

  it.each([
    [{ name: "   " }, false],
    [{ name: "x".repeat(201) }, false],
    [{ latitude: 90, longitude: 180 }, true],
    [{ latitude: -90, longitude: -180 }, true],
    [{ latitude: 90.0001 }, false],
    [{ longitude: -180.5 }, false],
    [{ latitude: null, longitude: null }, true],
    [{ dateFrom: "2026-07-10", dateTo: "2026-07-09" }, false],
    [{ dateFrom: "2026-07-10", dateTo: "2026-07-10" }, true],
    [{ dateFrom: "2026-07-10" }, true],
    [{ dateTo: "nächste Woche" }, false],
    [{ heroImageUrl: "not a url" }, false],
    [{ heroImageUrl: "https://example.org/hero.jpg" }, true],
    [{ description: "x".repeat(5000) }, true],
    [{ description: "x".repeat(5001) }, false],
    [{ website: "x".repeat(501) }, false],
    [{ publicSlug: "sommer-open" }, true],
    [{ publicSlug: "Sommer" }, false],
  ])("%j → valid %s", (patch, valid) => {
    expect(ev(patch).success).toBe(valid);
  });

  it("trims the event name", () => {
    const r = ev({ name: " Festival " });
    expect(r.success && r.data.name).toBe("Festival");
  });
});

describe("registrations", () => {
  it("the registration defaults need a name", () => {
    expect(registrationFormSchema.safeParse(registrationDefaults).success).toBe(false);
  });

  it.each([
    [{ name: "  " }, false],
    [{ name: "Kind, Erika", birthDate: "2015-06-01" }, true],
    [{ name: "Kind, Erika", birthDate: "2015" }, true],
    [{ name: "Kind, Erika", birthDate: "im Sommer" }, false],
    [{ name: "Kind, Erika", clubNumber: -1 }, false],
    [{ name: "Kind, Erika", klassenstufe: " 5a " }, true],
    [{ name: "Kind, Erika", klassenstufe: "x".repeat(21) }, false],
    [{ name: "Kind, Erika", registrantRelationship: "GRANDPARENT" }, false],
  ])("%j → valid %s", (body, valid) => {
    expect(registrationFormSchema.safeParse(body).success).toBe(valid);
  });

  it("a bulk registration takes 1..20 players", () => {
    const body = (n: number) => ({
      registrant: { registrantName: "Eltern" },
      consents: {},
      players: Array.from({ length: n }, (_, i) => ({ name: `Kind ${i + 1}` })),
    });
    expect(bulkRegistrationSchema.safeParse(body(0)).success).toBe(false);
    expect(bulkRegistrationSchema.safeParse(body(20)).success).toBe(true);
    expect(bulkRegistrationSchema.safeParse(body(21)).success).toBe(false);
  });

  it("the registrant relationship defaults to SELF and consents to false", () => {
    const r = bulkRegistrationSchema.safeParse({ registrant: {}, consents: {}, players: [{ name: "A" }] });
    expect(r.success && [r.data.registrant.registrantRelationship, r.data.consents.photoConsent]).toEqual([
      "SELF",
      false,
    ]);
  });

  it("a team registration refuses a blank team name and trims a real one", () => {
    const body = (teamName: string) => ({ teamName, consents: {}, players: [{ name: "Brett 1" }] });
    expect(teamRegistrationSchema.safeParse(body("   ")).success).toBe(false);
    const r = teamRegistrationSchema.safeParse(body(" SF Ulm 2 "));
    expect(r.success && r.data.teamName).toBe("SF Ulm 2");
  });

  it("bulk approve needs ids and a valid status", () => {
    expect(bulkRegistrationActionSchema.safeParse({ ids: [], status: "APPROVED" }).success).toBe(false);
    expect(bulkRegistrationActionSchema.safeParse({ ids: ["r1"], status: "PENDING" }).success).toBe(false);
    expect(bulkRegistrationActionSchema.safeParse({ ids: ["r1"], status: "REJECTED", rejectionNote: "voll" }).success).toBe(true);
  });
});

describe("settings PUT (partial body against the stored row)", () => {
  const stored = { ...tournamentDefaults, name: "Open", type: "SWISS", id: "t1", createdAt: new Date("2026-01-01") };

  it("a body with only the rounds changes only the rounds", () => {
    const r = parseTournamentSettingsUpdate({ rounds: 9 }, stored);
    expect([r.rounds, r.name, r.type]).toEqual([9, "Open", "SWISS"]);
  });

  it("a body that renames the tournament to blanks is refused", () => {
    expect(() => parseTournamentSettingsUpdate({ name: "   " }, stored)).toThrow();
  });

  it("switching club protection off with a stored threshold is refused", () => {
    const withThreshold = { ...stored, clubProtection: true, clubProtectionUntilRound: 4 };
    expect(() => parseTournamentSettingsUpdate({ clubProtection: false }, withThreshold)).toThrow();
  });

  it("a threshold alone is fine when the stored row has club protection on", () => {
    const on = { ...stored, clubProtection: true };
    expect(parseTournamentSettingsUpdate({ clubProtectionUntilRound: 3 }, on).clubProtectionUntilRound).toBe(3);
  });

  it("a changed scoring system is checked against the stored team bye value", () => {
    const team = { ...stored, type: "SWISS_TEAM", boardCount: 4, matchPointsForBye: 4, pairingsAccordingTo: "GAME_POINTS_1_HALF_0" };
    expect(() => parseTournamentSettingsUpdate({ pairingsAccordingTo: "MATCH_POINTS_2_1_0" }, team)).toThrow();
  });

  it("a stored problem in a field the body leaves alone does not block an unrelated change", () => {
    const legacy = { ...stored, chess960: false, chess960Sp: 12 }; // stored before the rule
    expect(parseTournamentSettingsUpdate({ rounds: 5 }, legacy).rounds).toBe(5);
  });

  it("an empty body validates the body alone and reports the required fields", () => {
    expect(() => parseTournamentSettingsUpdate({}, stored)).toThrow();
  });
});
