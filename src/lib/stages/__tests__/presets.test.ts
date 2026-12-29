import { describe, test, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expandPreset, expandSuggestion, PRESET_STAGE_NAME_KEYS } from "../presets";
import { stageConfigSchema, transitionRuleSchema, validatePipeline } from "@/lib/validations/stage";
import { suggestPipeline } from "@/lib/wizard/pipeline-suggestion";
import { bundleTranslator } from "@/test/bundle-translator";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

const MESSAGES_DIR = join(__dirname, "../../../../messages");
/** The German bundle — what every test that is not about names expands with. */
const deNames = bundleTranslator(de as Record<string, unknown>, "stages");

describe("expandPreset", () => {
  test("SWISS_TO_KO with no options falls back to a sensible default pipeline", () => {
    const drafts = expandPreset("SWISS_TO_KO", deNames);
    expect(drafts.length).toBe(2);
    expect(drafts[0].pairingSystem).toBe("SWISS");
    expect(drafts[1].pairingSystem).toBe("KNOCKOUT");
    expect(drafts[drafts.length - 1].transitionRule).toBeNull();
  });

  test("every draft's config validates against stageConfigSchema", () => {
    for (const preset of ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const) {
      const drafts = expandPreset(preset, deNames);
      for (const draft of drafts) {
        const result = stageConfigSchema.safeParse(draft.config);
        expect(result.success, `${preset} stage config should validate`).toBe(true);
      }
    }
  });

  test("every non-null transitionRule validates against transitionRuleSchema", () => {
    for (const preset of ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const) {
      const drafts = expandPreset(preset, deNames);
      for (const draft of drafts) {
        if (draft.transitionRule === null) continue;
        const result = transitionRuleSchema.safeParse(draft.transitionRule);
        expect(result.success, `${preset} transitionRule should validate`).toBe(true);
      }
    }
  });

  test("expanded pipelines pass validatePipeline for every preset (default sizing)", () => {
    for (const preset of ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const) {
      const drafts = expandPreset(preset, deNames);
      const issues = validatePipeline(
        drafts.map((d, i) => ({
          index: i,
          pairingSystem: d.pairingSystem,
          transitionRule: d.transitionRule,
          groupCount: d.groupCount,
          nonPow2: d.config.pairingSystem === "PLACEMENT_BRACKET" ? d.config.nonPow2 : undefined,
        })),
      );
      expect(issues, `${preset} pipeline should be valid`).toEqual([]);
    }
  });

  test("GROUPS_TO_KO sets groupCount on the round-robin stage only", () => {
    const drafts = expandPreset("GROUPS_TO_KO", deNames);
    expect(drafts[0].pairingSystem).toBe("ROUND_ROBIN");
    expect(drafts[0].groupCount).toBeGreaterThan(1);
    expect(drafts[1].groupCount).toBeUndefined();
  });

  test("GROUPS_TO_KO writes groupCount into the stage CONFIG too (single source of truth)", () => {
    // The `Stage.config` JSON is what a PATCH re-validates and what
    // `groupCountFromConfig` reads when the StageGroup rows have to be rebuilt —
    // if only the draft field carried it, editing the stage would silently drop
    // the groups.
    const drafts = expandPreset("GROUPS_TO_KO", deNames);
    expect(drafts[0].config).toMatchObject({
      pairingSystem: "ROUND_ROBIN",
      groupCount: drafts[0].groupCount,
    });
  });

  test("GROUPS_TO_KO's transition is per-group with cross-group seeding", () => {
    const rule = expandPreset("GROUPS_TO_KO", deNames).at(0)!.transitionRule!;
    expect(rule).toMatchObject({
      kind: "TOP_K_PER_GROUP",
      seeding: "CROSS_GROUP_SNAKE",
      tieAtCut: "TIEBREAK",
    });
  });

  test("SWISS_TO_PLACEMENT terminal stage is PLACEMENT_BRACKET with BYES", () => {
    const drafts = expandPreset("SWISS_TO_PLACEMENT", deNames);
    const last = drafts[drafts.length - 1];
    expect(last.pairingSystem).toBe("PLACEMENT_BRACKET");
    expect(last.config).toMatchObject({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" });
    expect(last.transitionRule).toBeNull();
  });

  test("registrationCount sizes the qualifier's advanceCount (k)", () => {
    const small = expandPreset("SWISS_TO_KO", deNames, { registrationCount: 12 });
    const big = expandPreset("SWISS_TO_KO", deNames, { registrationCount: 100 });
    const kOf = (drafts: ReturnType<typeof expandPreset>) => {
      const rule = drafts[0].transitionRule;
      return rule && rule.kind === "TOP_K" ? rule.k : undefined;
    };
    expect(kOf(small)).toBeDefined();
    expect(kOf(big)).toBeDefined();
    expect(kOf(big)!).toBeGreaterThanOrEqual(kOf(small)!);
  });

  test("totalRounds constrains the total round count across stages", () => {
    const drafts = expandPreset("SWISS_TO_KO", deNames, { registrationCount: 27, totalRounds: 6 });
    const totalRounds = drafts.reduce((sum, d) => sum + d.rounds, 0);
    expect(totalRounds).toBeLessThanOrEqual(6);
  });

  test("GROUPS_TO_KO falls back to the default field size when registrationCount doesn't split evenly", () => {
    // 13 doesn't divide evenly into 2 or 4 groups of 4-8 — GROUPS_TO_KO has no
    // native suggestion at this size, so expandPreset must still return one.
    const drafts = expandPreset("GROUPS_TO_KO", deNames, { registrationCount: 13 });
    expect(drafts.length).toBe(2);
    expect(drafts[0].pairingSystem).toBe("ROUND_ROBIN");
    expect(drafts[0].groupCount).toBeGreaterThan(1);
  });

  test("stage names are non-empty for every stage of every preset", () => {
    for (const preset of ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const) {
      for (const draft of expandPreset(preset, deNames)) {
        expect(draft.name.length).toBeGreaterThan(0);
      }
    }
  });
});

// ─── Stage names follow the acting user's locale ───────────────────────────

/**
 * Preset stage names are written into `Stage.name` and shown to everyone, so
 * they must come out in the locale of whoever applied the preset — not in
 * German regardless of it. `expandPreset`/`expandSuggestion` stay pure: the
 * caller hands in a translator for the `stages` namespace (client:
 * `useTranslations("stages")`, server: `getTranslations("stages")`).
 */
describe("preset stage names", () => {
  const PRESETS = ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"] as const;
  const EXPECTED: Record<"de" | "en", Record<(typeof PRESETS)[number], [string, string]>> = {
    // Today's German names, unchanged — existing tournaments and the German UI
    // keep exactly these.
    de: {
      SWISS_TO_KO: ["Vorrunde", "K.o.-Runde"],
      GROUPS_TO_KO: ["Gruppenphase", "K.o.-Runde"],
      SWISS_TO_PLACEMENT: ["Vorrunde", "Platzierungsrunde"],
    },
    en: {
      SWISS_TO_KO: ["Qualifier", "Knockout stage"],
      GROUPS_TO_KO: ["Group stage", "Knockout stage"],
      SWISS_TO_PLACEMENT: ["Qualifier", "Placement stage"],
    },
  };
  const BUNDLES = { de, en } as Record<"de" | "en", Record<string, unknown>>;

  for (const locale of ["de", "en"] as const) {
    for (const preset of PRESETS) {
      test(`${locale}: expandPreset(${preset}) names its stages ${EXPECTED[locale][preset].join(" → ")}`, () => {
        const drafts = expandPreset(preset, bundleTranslator(BUNDLES[locale], "stages"));
        expect(drafts.map((d) => d.name)).toEqual(EXPECTED[locale][preset]);
      });
    }

    test(`${locale}: expandSuggestion names every suggestion's stages like its preset`, () => {
      // 16 entrants: every preset has a suggestion at this size.
      const suggestions = suggestPipeline(16);
      expect(new Set(suggestions.map((s) => s.preset))).toEqual(new Set(PRESETS));
      for (const suggestion of suggestions) {
        const drafts = expandSuggestion(suggestion, bundleTranslator(BUNDLES[locale], "stages"));
        expect(drafts.map((d) => d.name), suggestion.rationaleKey).toEqual(
          EXPECTED[locale][suggestion.preset],
        );
      }
    });
  }

  test("the qualifier has its own preset key instead of reusing the wizard's UI copy", () => {
    // Persisted stage names and the wizard's starter-card copy must be able to
    // evolve separately: changing the card's wording must never change the
    // name a preset writes into Stage.name.
    expect(PRESET_STAGE_NAME_KEYS).toContain("presetStageName.qualifier");
    expect(PRESET_STAGE_NAME_KEYS.some((key) => key.startsWith("wizard."))).toBe(false);
  });

  test("every preset stage name key resolves to a non-empty message in all 31 locales", () => {
    const files = readdirSync(MESSAGES_DIR).filter((f) => f.endsWith(".json"));
    expect(files).toHaveLength(31);
    expect(PRESET_STAGE_NAME_KEYS.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const file of files) {
      const bundle = JSON.parse(readFileSync(join(MESSAGES_DIR, file), "utf-8"));
      const t = bundleTranslator(bundle, "stages");
      for (const key of PRESET_STAGE_NAME_KEYS) {
        try {
          if (t(key).trim() === "") missing.push(`${file}: stages.${key} (empty)`);
        } catch {
          missing.push(`${file}: stages.${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
