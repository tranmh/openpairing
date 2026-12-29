import { describe, it, expect, vi } from "vitest";
import {
  DEFAULT_CUT_SIZE,
  INDIVIDUAL_BUILDER_SYSTEMS,
  MAX_BUILDER_STAGES,
  TEAM_BUILDER_SYSTEMS,
  addStageDraft,
  builderSystems,
  clearServerIssuesForStage,
  convertDraftsToMode,
  createStageDraft,
  defaultConfigFor,
  defaultTransitionRule,
  derivedRoundsFor,
  draftsFromPreset,
  draftsFromSuggestion,
  draftsToPipelineInputs,
  entrySizeOf,
  groupCountOf,
  issuesForStage,
  keyServerIssues,
  mapApiDetailsToIssues,
  nextDraftKey,
  normalizePipeline,
  pipelineIssues,
  pipelineLevelIssues,
  rationaleMessageKey,
  removeStageDraft,
  reorderDrafts,
  roundsAreDerived,
  setStageSystem,
  stagePayload,
  submitStagePipeline,
  suggestionsFor,
  systemOf,
  toIndividualSystem,
  toTeamSystem,
  totalPlannedRounds,
  tournamentTypeForFirstStage,
  updateStageDraft,
  updateTransitionRule,
  type BuilderSystem,
  type StageDraft,
} from "../stage-builder-model";
import { stageBuilderSchema } from "@/lib/validations/stage";
import { isIndividualSystem, isTeamSystem } from "@/lib/tournament-types";
import { suggestPipeline } from "@/lib/wizard/pipeline-suggestion";
import { bundleTranslator } from "@/test/bundle-translator";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

/** The German bundle — what every test that is not about names expands with. */
const deStageNames = bundleTranslator(de as Record<string, unknown>, "stages");

/**
 * Pure model of the wizard's multi-stage builder (stage-builder-model.ts).
 *
 * This is where the builder's *behavior* is pinned — reorder semantics, preset /
 * suggestion expansion, live validation, and the exact stage-API call sequence —
 * because the repo has no DOM test environment (see
 * convert-type-button.test.ts) and the component is deliberately a thin renderer
 * over these functions.
 */

function draft(system: BuilderSystem, over: Partial<StageDraft> = {}): StageDraft {
  return { ...createStageDraft({ system, name: system, rounds: 5 }), ...over };
}

// ─── Systems ───────────────────────────────────────────────────────────────

describe("builder systems", () => {
  it("offers Swiss/RR/KO/placement for individual events and the three team systems for team events", () => {
    expect(builderSystems(false)).toEqual(INDIVIDUAL_BUILDER_SYSTEMS);
    expect(builderSystems(true)).toEqual(TEAM_BUILDER_SYSTEMS);
  });

  it("keeps each builder system list within its entrant family", () => {
    for (const system of TEAM_BUILDER_SYSTEMS) expect(isTeamSystem(system)).toBe(true);
    for (const system of INDIVIDUAL_BUILDER_SYSTEMS) {
      expect(isIndividualSystem(system)).toBe(true);
    }
  });

  it("never offers WAM — validatePipeline rejects it as an authored system", () => {
    expect([...INDIVIDUAL_BUILDER_SYSTEMS, ...TEAM_BUILDER_SYSTEMS]).not.toContain("WAM");
  });

  it("maps every offered system to a TournamentType except PLACEMENT_BRACKET", () => {
    for (const system of [...INDIVIDUAL_BUILDER_SYSTEMS, ...TEAM_BUILDER_SYSTEMS]) {
      const expected = system === "PLACEMENT_BRACKET" ? null : system;
      expect(tournamentTypeForFirstStage(system)).toBe(expected);
    }
  });

  it("pairs individual and team systems both ways (idempotent on team systems)", () => {
    expect(toTeamSystem("SWISS")).toBe("SWISS_TEAM");
    expect(toTeamSystem("SWISS_TEAM")).toBe("SWISS_TEAM");
    expect(toTeamSystem("ROUND_ROBIN")).toBe("RR_TEAM");
    expect(toTeamSystem("RR_TEAM")).toBe("RR_TEAM");
    expect(toTeamSystem("KNOCKOUT")).toBe("KNOCKOUT_TEAM");
    expect(toTeamSystem("KNOCKOUT_TEAM")).toBe("KNOCKOUT_TEAM");
    expect(toTeamSystem("PLACEMENT_BRACKET")).toBeNull();
  });

  it("derives rounds for bracket systems only", () => {
    expect(roundsAreDerived("KNOCKOUT")).toBe(true);
    expect(roundsAreDerived("KNOCKOUT_TEAM")).toBe(true);
    expect(roundsAreDerived("PLACEMENT_BRACKET")).toBe(true);
    expect(roundsAreDerived("SWISS")).toBe(false);
    expect(roundsAreDerived("SWISS_TEAM")).toBe(false);
    expect(roundsAreDerived("ROUND_ROBIN")).toBe(false);
    expect(roundsAreDerived("RR_TEAM")).toBe(false);
  });

  it("produces a schema-valid default config for every offered system", () => {
    for (const system of [...INDIVIDUAL_BUILDER_SYSTEMS, ...TEAM_BUILDER_SYSTEMS]) {
      const config = defaultConfigFor(system);
      expect(config.pairingSystem).toBe(system);
      const parsed = stageBuilderSchema.safeParse({
        stages: [{ key: "k", name: "n", rounds: 0, config, transitionRule: null }],
      });
      expect(parsed.success, `${system}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
    }
  });

  it("gives a placement stage an explicit nonPow2 choice (BYES, never undefined)", () => {
    expect(defaultConfigFor("PLACEMENT_BRACKET")).toEqual({
      pairingSystem: "PLACEMENT_BRACKET",
      nonPow2: "BYES",
    });
  });

  it("hands out unique draft keys", () => {
    const keys = new Set([nextDraftKey(), nextDraftKey(), nextDraftKey()]);
    expect(keys.size).toBe(3);
  });
});

// ─── Transition rule defaults + normalization ──────────────────────────────

describe("defaultTransitionRule", () => {
  it("cuts the whole stage when it is ungrouped", () => {
    expect(defaultTransitionRule({ pairingSystem: "SWISS" })).toEqual({
      kind: "TOP_K",
      k: DEFAULT_CUT_SIZE,
      seeding: "PRESERVE_RANK",
      tieAtCut: "TIEBREAK",
    });
  });

  it("cuts per group and crosses the groups when the stage is grouped", () => {
    expect(
      defaultTransitionRule({ pairingSystem: "ROUND_ROBIN", groupCount: 4 }, 2),
    ).toEqual({
      kind: "TOP_K_PER_GROUP",
      k: 2,
      seeding: "CROSS_GROUP_SNAKE",
      tieAtCut: "TIEBREAK",
    });
  });
});

describe("normalizePipeline", () => {
  it("clears the terminal stage's rule and gives every other stage one", () => {
    const out = normalizePipeline([
      draft("SWISS"),
      draft("KNOCKOUT", { transitionRule: defaultTransitionRule({ pairingSystem: "SWISS" }) }),
    ]);
    expect(out[0].transitionRule).not.toBeNull();
    expect(out[1].transitionRule).toBeNull();
  });

  it("switches a rule to TOP_K_PER_GROUP once its stage is split into groups", () => {
    const grouped = draft("ROUND_ROBIN", {
      config: { pairingSystem: "ROUND_ROBIN", groupCount: 2 },
      transitionRule: { kind: "TOP_K", k: 2, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
    });
    const out = normalizePipeline([grouped, draft("KNOCKOUT")]);
    expect(out[0].transitionRule).toMatchObject({ kind: "TOP_K_PER_GROUP", k: 2 });
  });

  it("drops CROSS_GROUP_SNAKE when the stage is not grouped (validatePipeline would reject it)", () => {
    const out = normalizePipeline([
      draft("SWISS", {
        transitionRule: { kind: "TOP_K", k: 4, seeding: "CROSS_GROUP_SNAKE", tieAtCut: "TIEBREAK" },
      }),
      draft("KNOCKOUT"),
    ]);
    expect(out[0].transitionRule?.seeding).toBe("PRESERVE_RANK");
    expect(pipelineIssues(out)).toEqual([]);
  });

  it("derives the bracket stage's rounds from the incoming cut (log2, bye-padded)", () => {
    const out = normalizePipeline([
      draft("SWISS", {
        transitionRule: { kind: "TOP_K", k: 8, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      }),
      draft("KNOCKOUT", { rounds: 99 }),
    ]);
    expect(out[1].rounds).toBe(3);
  });

  it("pads a non-power-of-two ALL_ADVANCE cut up to the next power of two", () => {
    const out = normalizePipeline([
      draft("SWISS", {
        transitionRule: { kind: "TOP_K", k: 10, seeding: "PRESERVE_RANK", tieAtCut: "ALL_ADVANCE" },
      }),
      draft("KNOCKOUT"),
    ]);
    // 10 entrants → 16-slot bracket → 4 rounds
    expect(out[1].rounds).toBe(4);
  });

  it("leaves a bracket stage at 0 rounds while its entry size is unknown", () => {
    const out = normalizePipeline([draft("KNOCKOUT", { rounds: 3 })]);
    expect(out[0].rounds).toBe(0);
  });

  it("is idempotent", () => {
    const once = normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]);
    expect(normalizePipeline(once)).toEqual(once);
  });
});

// ─── Entry size ────────────────────────────────────────────────────────────

describe("entrySizeOf / derivedRoundsFor", () => {
  it("has no entry size for the first stage (its roster is the whole field)", () => {
    expect(entrySizeOf([draft("SWISS"), draft("KNOCKOUT")], 0)).toBeUndefined();
  });

  it("reads TOP_K straight off the predecessor", () => {
    const drafts = normalizePipeline([
      draft("SWISS", {
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      }),
      draft("KNOCKOUT"),
    ]);
    expect(entrySizeOf(drafts, 1)).toBe(4);
    expect(derivedRoundsFor(drafts, 1)).toBe(2);
  });

  it("multiplies TOP_K_PER_GROUP by the predecessor's group count", () => {
    const drafts = normalizePipeline([
      draft("ROUND_ROBIN", {
        config: { pairingSystem: "ROUND_ROBIN", groupCount: 4 },
        transitionRule: {
          kind: "TOP_K_PER_GROUP",
          k: 2,
          seeding: "CROSS_GROUP_SNAKE",
          tieAtCut: "TIEBREAK",
        },
      }),
      draft("KNOCKOUT"),
    ]);
    expect(entrySizeOf(drafts, 1)).toBe(8);
    expect(derivedRoundsFor(drafts, 1)).toBe(3);
  });
});

// ─── Structural edits (dnd reorder, add, remove, system swap) ──────────────

describe("reorderDrafts (dnd-kit drag end)", () => {
  const swiss = draft("SWISS", { name: "Vorrunde" });
  const ko = draft("KNOCKOUT", { name: "K.o." });
  const start = normalizePipeline([swiss, ko]);

  it("moves the dragged card and hands the transition rule to the new non-terminal stage", () => {
    const out = reorderDrafts(start, ko.key, swiss.key);
    expect(out.map((d) => d.name)).toEqual(["K.o.", "Vorrunde"]);
    // The KO stage is now the qualifier and owns the cut; the Swiss stage is
    // terminal and must have no rule at all.
    expect(out[0].transitionRule).not.toBeNull();
    expect(out[1].transitionRule).toBeNull();
  });

  it("is a no-op when the card is dropped on itself or on an unknown id", () => {
    expect(reorderDrafts(start, swiss.key, swiss.key)).toBe(start);
    expect(reorderDrafts(start, swiss.key, "nope")).toBe(start);
  });

  it("keeps the derived bracket rounds correct after a reorder", () => {
    const withCut = normalizePipeline([
      draft("SWISS", {
        transitionRule: { kind: "TOP_K", k: 8, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      }),
      draft("KNOCKOUT"),
    ]);
    expect(withCut[1].rounds).toBe(3);
    const flipped = reorderDrafts(withCut, withCut[1].key, withCut[0].key);
    // The bracket is now first: its entry size is unknown again, so 0 (derived).
    expect(flipped[0].rounds).toBe(0);
  });
});

describe("addStageDraft / removeStageDraft", () => {
  it("appends and re-normalizes (the previous terminal stage gains a cut)", () => {
    const out = addStageDraft([draft("SWISS")], draft("KNOCKOUT"));
    expect(out).toHaveLength(2);
    expect(out[0].transitionRule).toMatchObject({ kind: "TOP_K" });
  });

  it("refuses to grow past the stage cap", () => {
    const many = normalizePipeline(
      Array.from({ length: MAX_BUILDER_STAGES }, () => draft("SWISS")),
    );
    expect(addStageDraft(many, draft("KNOCKOUT"))).toBe(many);
  });

  it("never removes the last stage (the API refuses it too)", () => {
    const single = [draft("SWISS")];
    expect(removeStageDraft(single, single[0].key)).toBe(single);
  });

  it("removing the terminal stage clears the new terminal stage's rule", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]);
    const out = removeStageDraft(drafts, drafts[1].key);
    expect(out).toHaveLength(1);
    expect(out[0].transitionRule).toBeNull();
  });
});

describe("setStageSystem / updateStageDraft / updateTransitionRule", () => {
  it("resets the config to the new system's defaults", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]);
    const out = setStageSystem(drafts, drafts[1].key, "PLACEMENT_BRACKET");
    expect(out[1].config).toEqual({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" });
    expect(systemOf(out[1])).toBe("PLACEMENT_BRACKET");
  });

  it("re-normalizes the cut when a stage becomes grouped through its config", () => {
    const drafts = normalizePipeline([draft("ROUND_ROBIN"), draft("KNOCKOUT")]);
    expect(drafts[0].transitionRule?.kind).toBe("TOP_K");
    const out = updateStageDraft(drafts, drafts[0].key, {
      config: { pairingSystem: "ROUND_ROBIN", groupCount: 2 },
    });
    expect(out[0].transitionRule?.kind).toBe("TOP_K_PER_GROUP");
    expect(groupCountOf(out[0].config)).toBe(2);
  });

  it("updates k and re-derives the following bracket's rounds in one step", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]);
    const out = updateTransitionRule(drafts, drafts[0].key, { k: 16 });
    expect(out[0].transitionRule?.k).toBe(16);
    expect(out[1].rounds).toBe(4);
  });

  it("sums the planned rounds for Tournament.rounds", () => {
    const drafts = normalizePipeline([
      draft("SWISS", {
        rounds: 4,
        transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      }),
      draft("KNOCKOUT"),
    ]);
    expect(totalPlannedRounds(drafts)).toBe(6);
  });
});

// ─── Live validation ───────────────────────────────────────────────────────

describe("pipelineIssues", () => {
  it("accepts a valid Swiss→KO pipeline", () => {
    expect(pipelineIssues(normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]))).toEqual([]);
  });

  // Review finding 7 (WAM knockout on stages): a knockout bracket pairs byes,
  // so an odd cut into it is valid.
  it("accepts a KO fed by an odd cut (the bracket pairs byes)", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]);
    const odd = updateTransitionRule(drafts, drafts[0].key, { k: 6 });
    expect(pipelineIssues(odd).map((i) => i.messageKey)).not.toContain("entryNotPowerOfTwo");
  });

  it("reports kTooSmall and teamIndividualMixForbidden from validatePipeline verbatim", () => {
    const mixed = normalizePipeline([
      {
        ...draft("SWISS_TEAM"),
        transitionRule: { kind: "TOP_K", k: 1, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
      },
      draft("KNOCKOUT"),
    ]);
    const keys = pipelineIssues(mixed).map((i) => i.messageKey);
    expect(keys).toContain("kTooSmall");
    expect(keys).toContain("teamIndividualMixForbidden");
  });

  it("mirrors the authoring-only rules the server cannot see", () => {
    const drafts = normalizePipeline([
      draft("SWISS", { name: "  ", rounds: 0 }),
      draft("KNOCKOUT"),
    ]);
    const keys = pipelineIssues(drafts).map((i) => i.messageKey);
    expect(keys).toContain("validation.nameRequired");
    expect(keys).toContain("validation.roundsRequired");
  });

  it("refuses a placement bracket as the FIRST stage (no TournamentType counterpart)", () => {
    const drafts = normalizePipeline([draft("PLACEMENT_BRACKET"), draft("KNOCKOUT")]);
    expect(pipelineIssues(drafts).map((i) => i.messageKey)).toContain(
      "validation.firstStageSystemNotAllowed",
    );
  });

  it("reports the stage cap as a pipeline-level issue, not a card issue", () => {
    const drafts = normalizePipeline(
      Array.from({ length: MAX_BUILDER_STAGES + 1 }, () => draft("SWISS")),
    );
    const issues = pipelineIssues(drafts);
    expect(pipelineLevelIssues(issues).map((i) => i.messageKey)).toContain(
      "validation.tooManyStages",
    );
    expect(issuesForStage(issues, 0).map((i) => i.messageKey)).not.toContain(
      "validation.tooManyStages",
    );
  });

  it("attaches issues to the card they belong to", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("KNOCKOUT", { name: "" })]);
    expect(issuesForStage(pipelineIssues(drafts), 1).map((i) => i.messageKey)).toEqual([
      "validation.nameRequired",
    ]);
    expect(issuesForStage(pipelineIssues(drafts), 0)).toEqual([]);
  });

  it("feeds validatePipeline dense indexes matching the card order", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("ROUND_ROBIN"), draft("KNOCKOUT")]);
    expect(draftsToPipelineInputs(drafts).map((i) => i.index)).toEqual([0, 1, 2]);
  });

  it("passes nonPow2 through only for placement stages", () => {
    const drafts = normalizePipeline([
      draft("SWISS"),
      draft("PLACEMENT_BRACKET", { config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" } }),
      draft("KNOCKOUT"),
    ]);
    expect(draftsToPipelineInputs(drafts).map((i) => i.nonPow2)).toEqual([
      undefined,
      "REJECT",
      undefined,
    ]);
  });
});

describe("groupCountOf", () => {
  it("reads groupCount only from the round-robin systems", () => {
    expect(groupCountOf({ pairingSystem: "ROUND_ROBIN", groupCount: 3 })).toBe(3);
    expect(groupCountOf({ pairingSystem: "RR_TEAM", groupCount: 4 })).toBe(4);
    expect(groupCountOf({ pairingSystem: "ROUND_ROBIN" })).toBe(0);
    for (const system of [...INDIVIDUAL_BUILDER_SYSTEMS, ...TEAM_BUILDER_SYSTEMS]) {
      if (system === "ROUND_ROBIN" || system === "RR_TEAM") continue;
      expect(groupCountOf(defaultConfigFor(system))).toBe(0);
    }
  });
});

// ─── Presets + suggestions ────────────────────────────────────────────────

describe("draftsFromPreset", () => {
  for (const preset of ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const) {
    it(`${preset} expands to a pipeline the API would accept`, () => {
      const drafts = draftsFromPreset(preset, { registrationCount: 16, stageName: deStageNames });
      expect(drafts.length).toBeGreaterThanOrEqual(2);
      expect(pipelineIssues(drafts)).toEqual([]);
      expect(stageBuilderSchema.safeParse({ stages: drafts }).success).toBe(true);
    });
  }

  it("GROUPS_TO_KO carries the authored groupCount and a per-group cut", () => {
    const drafts = draftsFromPreset("GROUPS_TO_KO", { registrationCount: 16, stageName: deStageNames });
    expect(groupCountOf(drafts[0].config)).toBeGreaterThan(1);
    expect(drafts[0].transitionRule).toMatchObject({
      kind: "TOP_K_PER_GROUP",
      seeding: "CROSS_GROUP_SNAKE",
    });
  });

  it("maps a preset onto the team systems in team mode", () => {
    const drafts = draftsFromPreset("SWISS_TO_KO", { registrationCount: 16, teamMode: true, stageName: deStageNames });
    expect(drafts.map((d) => systemOf(d))).toEqual(["SWISS_TEAM", "KNOCKOUT_TEAM"]);
    expect(pipelineIssues(drafts)).toEqual([]);
  });

  it("turns a placement terminal stage into a team knockout in team mode (v1 has no team placement)", () => {
    const drafts = draftsFromPreset("SWISS_TO_PLACEMENT", {
      registrationCount: 16,
      teamMode: true,
      stageName: deStageNames,
    });
    expect(drafts.map((d) => systemOf(d))).toEqual(["SWISS_TEAM", "KNOCKOUT_TEAM"]);
    expect(pipelineIssues(drafts)).toEqual([]);
  });

  it("uses the caller's stage names when a resolver is given", () => {
    const drafts = draftsFromPreset("SWISS_TO_KO", {
      registrationCount: 16,
      stageName: deStageNames,
      nameFor: ({ index }) => `Phase ${index + 1}`,
    });
    expect(drafts.map((d) => d.name)).toEqual(["Phase 1", "Phase 2"]);
  });
});

/**
 * The builder's preset cards and suggestion banner name the stages in the
 * arbiter's locale: the component hands `useTranslations("stages")` down as
 * `stageName`, and these are the names it then POSTs. German stays exactly what
 * it was.
 */
describe("draftsFromPreset / draftsFromSuggestion — localized stage names", () => {
  const enNames = bundleTranslator(en as Record<string, unknown>, "stages");
  const deNames = bundleTranslator(de as Record<string, unknown>, "stages");

  it.each([
    ["SWISS_TO_KO", false, ["Qualifier", "Knockout stage"]],
    ["GROUPS_TO_KO", false, ["Group stage", "Knockout stage"]],
    ["SWISS_TO_PLACEMENT", false, ["Qualifier", "Placement stage"]],
    ["SWISS_TO_KO", true, ["Qualifier", "Knockout stage"]],
    ["GROUPS_TO_KO", true, ["Group stage", "Knockout stage"]],
  ] as const)("en: %s (team mode %s) → %j", (preset, teamMode, names) => {
    const drafts = draftsFromPreset(preset, { registrationCount: 16, teamMode, stageName: enNames });
    expect(drafts.map((d) => d.name)).toEqual(names);
  });

  it.each([
    ["SWISS_TO_KO", false, ["Vorrunde", "K.o.-Runde"]],
    ["GROUPS_TO_KO", false, ["Gruppenphase", "K.o.-Runde"]],
    ["SWISS_TO_PLACEMENT", false, ["Vorrunde", "Platzierungsrunde"]],
    ["SWISS_TO_KO", true, ["Vorrunde", "K.o.-Runde"]],
    ["GROUPS_TO_KO", true, ["Gruppenphase", "K.o.-Runde"]],
  ] as const)("de: %s (team mode %s) → %j", (preset, teamMode, names) => {
    const drafts = draftsFromPreset(preset, { registrationCount: 16, teamMode, stageName: deNames });
    expect(drafts.map((d) => d.name)).toEqual(names);
  });

  it("en: Übernehmen on the 27/6 suggestion names Swiss → KO in English, team mode too", () => {
    const suggestion = suggestPipeline(27, { totalRounds: 6 })[0];
    expect(suggestion.preset).toBe("SWISS_TO_KO");
    for (const teamMode of [false, true]) {
      const drafts = draftsFromSuggestion(suggestion, { teamMode, stageName: enNames });
      expect(drafts.map((d) => d.name)).toEqual(["Qualifier", "Knockout stage"]);
    }
  });

  it("de: Übernehmen on the 27/6 suggestion keeps the German names", () => {
    const suggestion = suggestPipeline(27, { totalRounds: 6 })[0];
    const drafts = draftsFromSuggestion(suggestion, { stageName: deNames });
    expect(drafts.map((d) => d.name)).toEqual(["Vorrunde", "K.o.-Runde"]);
  });
});

describe("draftsFromSuggestion — the canonical 27 players / 6 rounds example", () => {
  const suggestions = suggestPipeline(27, { totalRounds: 6 });

  it("ranks '4 rounds of Swiss, then a knockout with the top 4' first", () => {
    expect(suggestions[0].preset).toBe("SWISS_TO_KO");
    expect(suggestions[0].stages).toEqual([
      { system: "SWISS", rounds: 4, advanceCount: 4 },
      { system: "KNOCKOUT", rounds: 2 },
    ]);
    expect(suggestions[0].rationaleKey).toBe("suggestion.swissToKo.withBudget");
  });

  it("Übernehmen fills the builder with Swiss(4 rounds, top 4) → KO(2 rounds)", () => {
    const drafts = draftsFromSuggestion(suggestions[0], { stageName: deStageNames });
    expect(drafts).toHaveLength(2);
    expect(systemOf(drafts[0])).toBe("SWISS");
    expect(drafts[0].rounds).toBe(4);
    expect(drafts[0].transitionRule).toEqual({
      kind: "TOP_K",
      k: 4,
      seeding: "PRESERVE_RANK",
      tieAtCut: "TIEBREAK",
    });
    expect(systemOf(drafts[1])).toBe("KNOCKOUT");
    expect(drafts[1].rounds).toBe(2);
    expect(drafts[1].transitionRule).toBeNull();
    expect(totalPlannedRounds(drafts)).toBe(6);
    expect(pipelineIssues(drafts)).toEqual([]);
  });

  it("every suggestion for 27/6 expands into a valid pipeline", () => {
    for (const suggestion of suggestions) {
      const drafts = draftsFromSuggestion(suggestion, { stageName: deStageNames });
      expect(pipelineIssues(drafts), suggestion.rationaleKey).toEqual([]);
      expect(stageBuilderSchema.safeParse({ stages: drafts }).success).toBe(true);
    }
  });

  it("drops placement suggestions in team mode", () => {
    const teamSuggestions = suggestionsFor(suggestions, true);
    expect(teamSuggestions.some((s) => s.preset === "SWISS_TO_PLACEMENT")).toBe(false);
    expect(suggestionsFor(suggestions, false)).toEqual(suggestions);
  });
});

describe("rationaleMessageKey", () => {
  it("flattens the .withBudget suffix (a bundle cannot hold both shapes of one key)", () => {
    expect(rationaleMessageKey("suggestion.swissToKo")).toBe("suggestion.swissToKo");
    expect(rationaleMessageKey("suggestion.swissToKo.withBudget")).toBe(
      "suggestion.swissToKoWithBudget",
    );
    expect(rationaleMessageKey("suggestion.groupsToKoTeams.withBudget")).toBe(
      "suggestion.groupsToKoTeamsWithBudget",
    );
  });

  it("covers every key suggestPipeline can emit across both modes and budgets", () => {
    const emitted = new Set<string>();
    for (const teams of [false, true]) {
      for (const budget of [undefined, 6, 7, 9]) {
        for (const n of [8, 16, 27, 32]) {
          for (const s of suggestPipeline(n, { teams, ...(budget ? { totalRounds: budget } : {}) })) {
            emitted.add(rationaleMessageKey(s.rationaleKey));
          }
        }
      }
    }
    // 3 preset families x {individual, teams} x {unbudgeted, budgeted}
    expect(emitted.size).toBe(12);
    for (const key of emitted) {
      expect(key.startsWith("suggestion.")).toBe(true);
      expect(key).not.toContain(".withBudget");
    }
  });
});

// ─── Submit sequence ───────────────────────────────────────────────────────

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function twoStageDrafts(): StageDraft[] {
  return draftsFromSuggestion(suggestPipeline(27, { totalRounds: 6 })[0], { stageName: deStageNames });
}

describe("submitStagePipeline", () => {
  it("GETs the implicit stage, PATCHes it, then POSTs the remaining stages in order", async () => {
    const drafts = twoStageDrafts();
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [{ id: "stage0", index: 0 }] }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "stage0" }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "stage1" }));

    const result = await submitStagePipeline({ tournamentId: "t1", drafts, fetchImpl });

    expect(result.ok).toBe(true);
    expect(result.calls).toEqual([
      "GET /api/tournaments/t1/stages",
      "PATCH /api/tournaments/t1/stages/stage0",
      "POST /api/tournaments/t1/stages",
    ]);
    // n+1 writes for n stages, not 2n-1: each POST already carries its own rule.
    expect(fetchImpl).toHaveBeenCalledTimes(3);

    const patchInit = fetchImpl.mock.calls[1][1]!;
    expect(patchInit.method).toBe("PATCH");
    expect(JSON.parse(String(patchInit.body))).toEqual(stagePayload(drafts[0]));

    const postInit = fetchImpl.mock.calls[2][1]!;
    expect(postInit.method).toBe("POST");
    expect(JSON.parse(String(postInit.body))).toEqual(stagePayload(drafts[1]));
    // The terminal stage is submitted with transitionRule: null.
    expect(JSON.parse(String(postInit.body)).transitionRule).toBeNull();
  });

  it("issues one POST per additional stage, in pipeline order", async () => {
    const drafts = normalizePipeline([
      draft("SWISS", { name: "A" }),
      draft("ROUND_ROBIN", { name: "B" }),
      draft("KNOCKOUT", { name: "C" }),
    ]);
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [{ id: "s0", index: 0 }] }))
      .mockResolvedValue(jsonResponse(201, {}));

    const result = await submitStagePipeline({ tournamentId: "t1", drafts, fetchImpl });

    expect(result.ok).toBe(true);
    expect(result.calls.filter((c) => c.startsWith("POST"))).toHaveLength(2);
    const names = fetchImpl.mock.calls
      .slice(1)
      .map((call) => JSON.parse(String(call[1]!.body)).name);
    expect(names).toEqual(["A", "B", "C"]);
  });

  it("maps a rejected PATCH's details[].messageKey onto the first card", async () => {
    const drafts = twoStageDrafts();
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [{ id: "s0", index: 0 }] }))
      .mockResolvedValueOnce(
        jsonResponse(400, {
          error: "pipeline invalid",
          details: [{ path: [0, "transitionRule", "k"], messageKey: "kTooSmall" }],
        }),
      );

    const result = await submitStagePipeline({ tournamentId: "t1", drafts, fetchImpl });

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([
      { path: [0, "transitionRule", "k"], messageKey: "kTooSmall", namespace: "stagesApi" },
    ]);
    expect(result.errorMessage).toBe("pipeline invalid");
    // No POST is attempted once the pipeline is known to be invalid.
    expect(result.calls).toHaveLength(2);
  });

  it("attributes a rejected POST to the stage that request was about", async () => {
    const drafts = normalizePipeline([
      draft("SWISS", { name: "A" }),
      draft("ROUND_ROBIN", { name: "B" }),
      draft("KNOCKOUT", { name: "C" }),
    ]);
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [{ id: "s0", index: 0 }] }))
      .mockResolvedValueOnce(jsonResponse(200, {}))
      .mockResolvedValueOnce(jsonResponse(201, {}))
      .mockResolvedValueOnce(
        jsonResponse(400, { error: "nope", details: [{ path: ["config"], message: "bad" }] }),
      );

    const result = await submitStagePipeline({ tournamentId: "t1", drafts, fetchImpl });

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([
      { path: [2, "config"], messageKey: "validation.serverRejected", namespace: "stages" },
    ]);
  });

  it("stops before writing anything when the server holds MORE stages than drafts", async () => {
    // Two drafts, three stages: the pipeline on the server is not the one being
    // authored here (someone removed cards, or edited it elsewhere). Interleaving
    // writes into it would produce a pipeline nobody designed — M1 refuses with a
    // real, translatable message instead of an unexplained failure.
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          stages: [
            { id: "s0", index: 0 },
            { id: "s1", index: 1 },
            { id: "s2", index: 2 },
          ],
        }),
      );

    const result = await submitStagePipeline({
      tournamentId: "t1",
      drafts: twoStageDrafts(),
      fetchImpl,
    });

    expect(result.ok).toBe(false);
    expect(result.errorMessageKey).toBe("wizard.pipelineConflict");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refuses a tournament with no stages at all", async () => {
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [] }));

    const result = await submitStagePipeline({
      tournamentId: "t1",
      drafts: twoStageDrafts(),
      fetchImpl,
    });

    expect(result).toMatchObject({
      ok: false,
      errorMessageKey: "wizard.pipelineConflict",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("surfaces a failing GET without touching any stage", async () => {
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(409, { error: "locked" }));

    const result = await submitStagePipeline({
      tournamentId: "t1",
      drafts: twoStageDrafts(),
      fetchImpl,
    });

    expect(result).toMatchObject({ ok: false, errorMessage: "locked" });
    expect(result.calls).toEqual(["GET /api/tournaments/t1/stages"]);
  });

  it("survives a response body that is not JSON", async () => {
    const fetchImpl = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () =>
        ({
          ok: false,
          status: 500,
          json: async () => {
            throw new Error("not json");
          },
        }) as unknown as Response,
    );

    const result = await submitStagePipeline({
      tournamentId: "t1",
      drafts: twoStageDrafts(),
      fetchImpl,
    });
    expect(result.ok).toBe(false);
    expect(result.issues).toEqual([]);
  });
});

describe("stagePayload / mapApiDetailsToIssues", () => {
  it("sends exactly the create payload — no client-only key, name trimmed", () => {
    const payload = stagePayload(draft("SWISS", { name: "  Vorrunde  " }));
    expect(Object.keys(payload).sort()).toEqual(["config", "name", "rounds", "transitionRule"]);
    expect(payload.name).toBe("Vorrunde");
  });

  it("ignores a non-array details field", () => {
    expect(mapApiDetailsToIssues(undefined, 0)).toEqual([]);
    expect(mapApiDetailsToIssues({ nope: true }, 0)).toEqual([]);
  });

  it("falls back to the request's stage index when a messageKey detail has no path", () => {
    expect(mapApiDetailsToIssues([{ messageKey: "pipelineInvalid" }], 2)).toEqual([
      { path: [2], messageKey: "pipelineInvalid", namespace: "stagesApi" },
    ]);
  });
});

// ─── M1: resumable submit ──────────────────────────────────────────────────

describe("submitStagePipeline resumes a half-written pipeline (M1)", () => {
  /** Three drafts, so "the middle one already exists" is expressible. */
  function threeStageDrafts(): StageDraft[] {
    return normalizePipeline([
      draft("SWISS", { name: "Vorrunde", rounds: 5 }),
      draft("ROUND_ROBIN", { name: "Zwischenrunde", rounds: 3 }),
      draft("KNOCKOUT", { name: "Endrunde" }),
    ]);
  }

  it("a retry after the LAST POST failed re-PATCHes stage 0 and POSTs only what is missing", async () => {
    // First attempt: GET → PATCH → POST(ok) → POST(500).
    const drafts = threeStageDrafts();
    const first = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [{ id: "s0", index: 0 }] }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "s0" }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "s1" }))
      .mockResolvedValueOnce(jsonResponse(500, { error: "boom" }));

    const failed = await submitStagePipeline({
      tournamentId: "t1",
      drafts,
      fetchImpl: first,
    });
    expect(failed.ok).toBe(false);
    expect(failed.calls).toEqual([
      "GET /api/tournaments/t1/stages",
      "PATCH /api/tournaments/t1/stages/s0",
      "POST /api/tournaments/t1/stages",
      "POST /api/tournaments/t1/stages",
    ]);

    // Retry: the GET now reports the two stages the first attempt wrote.
    const second = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          stages: [
            { id: "s0", index: 0 },
            { id: "s1", index: 1 },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { id: "s0" }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "s2" }));

    const resumed = await submitStagePipeline({
      tournamentId: "t1",
      drafts,
      fetchImpl: second,
    });

    expect(resumed.ok).toBe(true);
    // Exactly ONE POST — draft 1 already had a stage and must not be duplicated.
    expect(resumed.calls).toEqual([
      "GET /api/tournaments/t1/stages",
      "PATCH /api/tournaments/t1/stages/s0",
      "POST /api/tournaments/t1/stages",
    ]);
    // …and it carried the THIRD draft, not the second.
    const posted = JSON.parse(String(second.mock.calls[2][1]!.body));
    expect(posted.name).toBe("Endrunde");
  });

  it("a retry after the FIRST POST failed writes every missing stage", async () => {
    const drafts = threeStageDrafts();
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(jsonResponse(200, { stages: [{ id: "s0", index: 0 }] }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "s0" }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "s1" }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "s2" }));

    const result = await submitStagePipeline({
      tournamentId: "t1",
      drafts,
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    expect(result.calls.filter((c) => c.startsWith("POST"))).toHaveLength(2);
  });

  it("a retry of an ALREADY COMPLETE pipeline writes no POST at all (idempotent)", async () => {
    const drafts = threeStageDrafts();
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          stages: [
            { id: "s0", index: 0 },
            { id: "s1", index: 1 },
            { id: "s2", index: 2 },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { id: "s0" }));

    const result = await submitStagePipeline({
      tournamentId: "t1",
      drafts,
      fetchImpl,
    });
    expect(result.ok).toBe(true);
    expect(result.calls).toEqual([
      "GET /api/tournaments/t1/stages",
      "PATCH /api/tournaments/t1/stages/s0",
    ]);
  });

  it("resumes against the stage list order, not the response order", async () => {
    const drafts = threeStageDrafts();
    const fetchImpl = vi
      .fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(
        // Deliberately shuffled — `index` is the ordering key, not array position.
        jsonResponse(200, {
          stages: [
            { id: "s1", index: 1 },
            { id: "s0", index: 0 },
          ],
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { id: "s0" }))
      .mockResolvedValueOnce(jsonResponse(201, { id: "s2" }));

    const result = await submitStagePipeline({ tournamentId: "t1", drafts, fetchImpl });
    expect(result.ok).toBe(true);
    // stage 0 is PATCHed by id, so the shuffle must not send the PATCH to s1.
    expect(result.calls[1]).toBe("PATCH /api/tournaments/t1/stages/s0");
  });
});

// ─── M2: individual ↔ team conversion ──────────────────────────────────────

describe("toIndividualSystem", () => {
  it("is the inverse of toTeamSystem for every pair", () => {
    expect(
      (["SWISS", "ROUND_ROBIN", "KNOCKOUT"] as BuilderSystem[]).map((s) => [
        s,
        toTeamSystem(s),
        toIndividualSystem(toTeamSystem(s)!),
      ]),
    ).toEqual([
      ["SWISS", "SWISS_TEAM", "SWISS"],
      ["ROUND_ROBIN", "RR_TEAM", "ROUND_ROBIN"],
      ["KNOCKOUT", "KNOCKOUT_TEAM", "KNOCKOUT"],
    ]);
  });

  it("leaves a placement bracket alone — it is already individual-only", () => {
    expect(toIndividualSystem("PLACEMENT_BRACKET")).toBe("PLACEMENT_BRACKET");
  });
});

describe("convertDraftsToMode (M2)", () => {
  it("is a no-op when the drafts already belong to the mode", () => {
    const drafts = normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]);
    const result = convertDraftsToMode(drafts, false);
    expect(result.changed).toBe(false);
    expect(result.drafts).toBe(drafts);
  });

  it("individual → team converts every system in place", () => {
    const drafts = normalizePipeline([
      draft("SWISS", { name: "Vorrunde", rounds: 5 }),
      draft("ROUND_ROBIN", { name: "Zwischenrunde", rounds: 3 }),
      draft("KNOCKOUT", { name: "Endrunde" }),
    ]);
    const { drafts: converted, changed } = convertDraftsToMode(drafts, true);
    expect(changed).toBe(true);
    expect(converted.map(systemOf)).toEqual(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);
    // Names and authored round counts are the arbiter's work — they survive.
    expect(converted.map((d) => d.name)).toEqual(["Vorrunde", "Zwischenrunde", "Endrunde"]);
    expect(converted[0].rounds).toBe(5);
    expect(converted[1].rounds).toBe(3);
  });

  it("a PLACEMENT_BRACKET becomes a team knockout (v1 has no team placement)", () => {
    const drafts = normalizePipeline([
      draft("SWISS", { name: "Vorrunde", rounds: 5 }),
      draft("PLACEMENT_BRACKET", { name: "Platzierung" }),
    ]);
    const { drafts: converted } = convertDraftsToMode(drafts, true);
    expect(converted.map(systemOf)).toEqual(["SWISS_TEAM", "KNOCKOUT_TEAM"]);
  });

  it("team → individual converts back", () => {
    const drafts = normalizePipeline([
      draft("SWISS_TEAM", { name: "Vorrunde", rounds: 5 }),
      draft("KNOCKOUT_TEAM", { name: "Endrunde" }),
    ]);
    const { drafts: converted, changed } = convertDraftsToMode(drafts, false);
    expect(changed).toBe(true);
    expect(converted.map(systemOf)).toEqual(["SWISS", "KNOCKOUT"]);
  });

  it("the result is a VALID pipeline the API would accept", () => {
    const drafts = normalizePipeline([
      draft("ROUND_ROBIN", {
        name: "Gruppen",
        rounds: 4,
        config: { pairingSystem: "ROUND_ROBIN", groupCount: 4 },
      }),
      draft("KNOCKOUT", { name: "Endrunde" }),
    ]);
    const { drafts: converted } = convertDraftsToMode(drafts, true);
    // Every card's system is offered by the team builder …
    for (const d of converted) {
      expect(builderSystems(true)).toContain(systemOf(d));
    }
    // … and the pipeline validates. (The grouped cut is dropped with the config,
    // so the rule normalizes back to a plain TOP_K — which is consistent.)
    expect(pipelineIssues(converted)).toEqual([]);
    expect(stageBuilderSchema.safeParse({ stages: converted }).success).toBe(true);
  });

  it("stage 0 keeps a real TournamentType after conversion (what the wizard posts)", () => {
    const { drafts: converted } = convertDraftsToMode(
      normalizePipeline([draft("SWISS"), draft("KNOCKOUT")]),
      true,
    );
    expect(tournamentTypeForFirstStage(systemOf(converted[0]))).toBe("SWISS_TEAM");
  });

  it("bracket stages come out with derived (not carried-over) round counts", () => {
    const drafts = normalizePipeline([
      draft("SWISS", { name: "V", rounds: 5 }),
      draft("KNOCKOUT", { name: "E" }),
    ]);
    const { drafts: converted } = convertDraftsToMode(drafts, true);
    // DEFAULT_CUT_SIZE qualifiers → log2(4) = 2 rounds.
    expect(converted[1].rounds).toBe(Math.log2(DEFAULT_CUT_SIZE));
  });
});

// ─── M5: server issues keyed by the draft's stable id ──────────────────────

describe("keyServerIssues / issuesForStage / clearServerIssuesForStage (M5)", () => {
  function pipeline(): StageDraft[] {
    return normalizePipeline([
      draft("SWISS", { name: "A" }),
      draft("ROUND_ROBIN", { name: "B" }),
      draft("KNOCKOUT", { name: "C" }),
    ]);
  }

  it("stamps each issue with the key of the card it was raised for", () => {
    const drafts = pipeline();
    const keyed = keyServerIssues(
      mapApiDetailsToIssues([{ messageKey: "pipelineInvalid", path: [1] }], 1),
      drafts,
    );
    expect(keyed[0].stageKey).toBe(drafts[1].key);
  });

  it("keeps a pipeline-level issue unkeyed (it belongs to no card)", () => {
    const keyed = keyServerIssues(
      [{ path: [], messageKey: "pipelineInvalid", namespace: "stagesApi" }],
      pipeline(),
    );
    expect(keyed).toHaveLength(1);
    expect(keyed[0].stageKey).toBeUndefined();
    expect(pipelineLevelIssues(keyed)).toHaveLength(1);
  });

  it("drops an issue whose index the list no longer has", () => {
    expect(
      keyServerIssues(
        [{ path: [7, "name"], messageKey: "x", namespace: "stagesApi" }],
        pipeline(),
      ),
    ).toEqual([]);
  });

  it("REORDERING after a failed submit keeps the issue on the right card", () => {
    const drafts = pipeline();
    const [a, b, c] = drafts;
    // The server complained about card B (index 1).
    const keyed = keyServerIssues(
      [{ path: [1, "rounds"], messageKey: "stageRoundsInvalid", namespace: "stagesApi" }],
      drafts,
    );

    // The arbiter drags C to the front: order is now C, A, B.
    const moved = reorderDrafts(drafts, c.key, a.key);
    expect(moved.map((d) => d.name)).toEqual(["C", "A", "B"]);

    // Position 1 is now A — which is exactly what the index-keyed lookup used to
    // hand the error to.
    expect(issuesForStage(keyed, 1, moved[1].key)).toEqual([]);
    // B has moved to position 2 and still carries its own error.
    expect(issuesForStage(keyed, 2, moved[2].key)).toHaveLength(1);
    expect(moved[2].key).toBe(b.key);
    // Sanity: C (position 0) is clean.
    expect(issuesForStage(keyed, 0, moved[0].key)).toEqual([]);
  });

  it("unkeyed (live) issues still match on position — nothing changes for them", () => {
    const live = pipelineIssues([draft("SWISS", { name: "" })]);
    expect(live.some((i) => i.messageKey === "validation.nameRequired")).toBe(true);
    expect(issuesForStage(live, 0, "whatever")).toEqual(
      live.filter((i) => i.path[0] === 0),
    );
  });

  it("editing a card retires ITS server issue and leaves the others alone", () => {
    const drafts = pipeline();
    const keyed = keyServerIssues(
      [
        { path: [0], messageKey: "one", namespace: "stagesApi" },
        { path: [1], messageKey: "two", namespace: "stagesApi" },
      ],
      drafts,
    );
    const after = clearServerIssuesForStage(keyed, drafts[0].key);
    expect(after.map((i) => i.messageKey)).toEqual(["two"]);
    expect(after[0].stageKey).toBe(drafts[1].key);
  });
});
