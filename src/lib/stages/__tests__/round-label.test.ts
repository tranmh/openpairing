import { describe, test, expect, vi } from "vitest";

/**
 * Stage-aware round labels (Phase 10, docs/plans/multi-stage-pipeline.md
 * §Round labels). The whole point is that the label data is translation-free and
 * the rendering is key-driven, so the assertions are about KEYS and PARAMS, never
 * about German strings.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  buildStageRoundLabelData,
  renderStageRoundLabel,
  stageRoundLabel,
  stageRoundLabelMap,
  type StageRoundLabelStage,
} from "@/lib/stages/round-label";
import { isBracketSystem } from "@/lib/tournament-types";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";

/** Echoes the key so the assertions can see exactly which key was chosen. */
const keyEcho = (key: string, params?: Record<string, unknown>) =>
  params && Object.keys(params).length > 0
    ? `${key}(${Object.entries(params)
        .map(([k, v]) => `${k}=${v}`)
        .join(",")})`
    : key;

function stage(over: Partial<StageRoundLabelStage> = {}): StageRoundLabelStage {
  return { name: "Vorrunde", pairingSystem: "SWISS", isPlayoff: false, ...over };
}

describe("buildStageRoundLabelData", () => {
  test("a single-stage tournament keeps the plain global number", () => {
    const data = buildStageRoundLabelData({
      round: { roundNumber: 5 },
      stage: stage(),
      multiStage: false,
    });
    expect(data).toEqual({
      kind: "PLAIN",
      messageKey: "stages.roundLabel.plain",
      params: { n: 5 },
    });
  });

  test("a round with no stage at all also stays plain", () => {
    const data = buildStageRoundLabelData({
      round: { roundNumber: 2 },
      stage: null,
      multiStage: true,
    });
    expect(data.kind).toBe("PLAIN");
  });

  test("a score stage names itself and keeps the GLOBAL round number", () => {
    const data = buildStageRoundLabelData({
      round: { roundNumber: 5 },
      stage: stage({ name: "Vorrunde" }),
      multiStage: true,
    });
    expect(data).toEqual({
      kind: "IN_STAGE",
      messageKey: "stages.roundLabel.inStage",
      // Global, not stage-local: it is the number every link, export and schedule uses.
      params: { n: 5, stage: "Vorrunde" },
    });
  });

  test.each([
    ["SWISS", "IN_STAGE"],
    ["ROUND_ROBIN", "IN_STAGE"],
    ["SWISS_TEAM", "IN_STAGE"],
    ["RR_TEAM", "IN_STAGE"],
    ["WAM", "IN_STAGE"],
    ["KNOCKOUT", "BRACKET"],
    ["KNOCKOUT_TEAM", "BRACKET"],
    ["PLACEMENT_BRACKET", "BRACKET"],
  ] as const)("%s dispatches to %s", (system, kind) => {
    const data = buildStageRoundLabelData({
      round: { roundNumber: 3, koBracketType: "WINNER", koRoundIndex: 0 },
      stage: stage({ pairingSystem: system }),
      multiStage: true,
      totalRounds: 3,
    });
    expect(data.kind).toBe(kind);
  });

  test("a playoff wins over its pairing system — a 2-player Stichkampf is a KNOCKOUT", () => {
    const data = buildStageRoundLabelData({
      round: { roundNumber: 6, koBracketType: "WINNER", koRoundIndex: 0 },
      stage: stage({ name: "Stichkampf", pairingSystem: "KNOCKOUT", isPlayoff: true }),
      multiStage: true,
      totalRounds: 3,
      stageRoundNumbers: [6],
    });
    // Without the playoff branch this single game would read "Finale" against the
    // real bracket's depth — the cosmetic defect Phase 6 recorded.
    expect(data).toEqual({
      kind: "PLAYOFF",
      messageKey: "stages.roundLabel.playoff",
      params: { n: 1 },
    });
  });

  test("a multi-round Stichkampf numbers its rounds LOCALLY", () => {
    const data = buildStageRoundLabelData({
      round: { roundNumber: 8 },
      stage: stage({ name: "Stichkampf", pairingSystem: "ROUND_ROBIN", isPlayoff: true }),
      multiStage: true,
      stageRoundNumbers: [7, 8, 9],
    });
    expect(data).toEqual({
      kind: "PLAYOFF",
      messageKey: "stages.roundLabel.playoffRound",
      params: { n: 2 },
    });
  });

  test("bracket data carries only serializable inputs (it travels in a snapshot)", () => {
    const data = buildStageRoundLabelData({
      round: {
        roundNumber: 7,
        koBracketType: "WINNER",
        koRoundIndex: 1,
        koTiebreakStage: "RAPID",
      },
      stage: stage({ name: "Endrunde", pairingSystem: "KNOCKOUT" }),
      multiStage: true,
      totalRounds: 3,
    });
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(data).toEqual({
      kind: "BRACKET",
      round: {
        roundNumber: 7,
        koBracketType: "WINNER",
        koRoundIndex: 1,
        koTiebreakStage: "RAPID",
      },
      totalRounds: 3,
    });
  });
});

describe("renderStageRoundLabel", () => {
  test("score rounds resolve a stages.* key with both params", () => {
    expect(
      stageRoundLabel(
        { round: { roundNumber: 5 }, stage: stage(), multiStage: true },
        keyEcho,
      ),
    ).toBe("stages.roundLabel.inStage(n=5,stage=Vorrunde)");
  });

  test("bracket rounds are re-scoped onto the knockout namespace, not duplicated", () => {
    // The KO label arithmetic lives in `buildKoRoundLabel` and must not be
    // reimplemented here: rendering delegates and only prefixes the namespace.
    expect(
      stageRoundLabel(
        {
          round: { roundNumber: 6, koBracketType: "WINNER", koRoundIndex: 1 },
          stage: stage({ pairingSystem: "KNOCKOUT" }),
          multiStage: true,
          totalRounds: 3,
        },
        keyEcho,
      ),
    ).toBe("knockout.roundLabel.semiFinal");
  });

  test("a tiebreak sub-round keeps the KO suffix", () => {
    expect(
      stageRoundLabel(
        {
          round: {
            roundNumber: 6,
            koBracketType: "WINNER",
            koRoundIndex: 2,
            koTiebreakStage: "BLITZ",
          },
          stage: stage({ pairingSystem: "KNOCKOUT" }),
          multiStage: true,
          totalRounds: 3,
        },
        keyEcho,
      ),
    ).toBe("knockout.roundLabel.final — knockout.tiebreakStageSuffix.blitz");
  });

  test("a placement round uses the placement round key", () => {
    expect(
      stageRoundLabel(
        {
          round: { roundNumber: 4, koBracketType: "PLACEMENT", koRoundIndex: 1 },
          stage: stage({ pairingSystem: "PLACEMENT_BRACKET" }),
          multiStage: true,
          totalRounds: 3,
        },
        keyEcho,
      ),
    ).toBe("knockout.roundLabel.placementRound(n=2)");
  });

  test("renderStageRoundLabel is the inverse of buildStageRoundLabelData", () => {
    const input = {
      round: { roundNumber: 2 },
      stage: stage({ name: "Gruppen", pairingSystem: "ROUND_ROBIN" as const }),
      multiStage: true,
    };
    expect(renderStageRoundLabel(buildStageRoundLabelData(input), keyEcho)).toBe(
      stageRoundLabel(input, keyEcho),
    );
  });
});

describe("stageRoundLabelMap", () => {
  test("maps every round of the stage, keyed by its global number", () => {
    const map = stageRoundLabelMap(
      {
        rounds: [{ roundNumber: 4 }, { roundNumber: 5 }],
        stage: stage({ name: "Vorrunde" }),
        multiStage: true,
      },
      keyEcho,
    );
    expect(map).toEqual({
      4: "stages.roundLabel.inStage(n=4,stage=Vorrunde)",
      5: "stages.roundLabel.inStage(n=5,stage=Vorrunde)",
    });
  });

  test("a classic tournament gets plain labels (callers pass multiStage: false)", () => {
    const map = stageRoundLabelMap(
      { rounds: [{ roundNumber: 1 }], stage: stage(), multiStage: false },
      keyEcho,
    );
    expect(map).toEqual({ 1: "stages.roundLabel.plain(n=1)" });
  });

  test("derives the local playoff index from the stage's own round list", () => {
    const map = stageRoundLabelMap(
      {
        rounds: [{ roundNumber: 9 }, { roundNumber: 10 }],
        stage: stage({ name: "Stichkampf", isPlayoff: true, pairingSystem: "ROUND_ROBIN" }),
        multiStage: true,
      },
      keyEcho,
    );
    expect(map).toEqual({
      9: "stages.roundLabel.playoffRound(n=1)",
      10: "stages.roundLabel.playoffRound(n=2)",
    });
  });
});

describe("isBracketSystem (stages labelled by bracket position)", () => {
  test("exactly the three bracket systems", () => {
    expect(
      (
        [
          "SWISS",
          "ROUND_ROBIN",
          "SWISS_TEAM",
          "RR_TEAM",
          "WAM",
          "KNOCKOUT",
          "KNOCKOUT_TEAM",
          "PLACEMENT_BRACKET",
        ] as const
      ).filter(isBracketSystem),
    ).toEqual(["KNOCKOUT", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"]);
  });
});

describe("i18n keys exist in the hand-authored bundles", () => {
  test.each(["plain", "inStage", "playoff", "playoffRound"])(
    "stages.roundLabel.%s",
    (key) => {
      const bundles = { de, en } as Record<
        string,
        { stages: { roundLabel: Record<string, string> } }
      >;
      for (const [locale, bundle] of Object.entries(bundles)) {
        expect(bundle.stages.roundLabel[key], `${locale}.stages.roundLabel.${key}`).toBeTruthy();
      }
    },
  );

  test.each([
    "navLabel",
    "finalRanking",
    "finalRankingPending",
    "exitStage",
    "bracketInProgress",
    "noCrosstableForBracket",
  ])("stages.tabs.%s", (key) => {
    const bundles = { de, en } as Record<
      string,
      { stages: { tabs: Record<string, string> } }
    >;
    for (const [locale, bundle] of Object.entries(bundles)) {
      expect(bundle.stages.tabs[key], `${locale}.stages.tabs.${key}`).toBeTruthy();
    }
  });
});
