import { describe, expect, it } from "vitest";
import { createTranslator } from "use-intl/core";
import en from "../../../../messages/en.json";
import de from "../../../../messages/de.json";
import { SWT_EXPLAIN_NAMESPACE, type ExplainTranslate } from "@/lib/parsers/swt/explain";
import { OVERWRITE_REFUSAL_VARIANTS, overwriteRefusalWorkarounds, renderOverwriteRefusal } from "../overwrite-explain";
import type { OverwriteRefusal } from "../overwrite-plan";

function translator(messages: typeof en): ExplainTranslate {
  const t = createTranslator({ locale: "en", messages, namespace: SWT_EXPLAIN_NAMESPACE as never });
  return (key, params) => (t as unknown as (k: string, p?: Record<string, string | number>) => string)(key, params);
}

const CODE: Record<(typeof OVERWRITE_REFUSAL_VARIANTS)[number], OverwriteRefusal["code"]> = {
  duplicateIdInFile: "SWT_OVERWRITE_AMBIGUOUS",
  duplicateIdHere: "SWT_OVERWRITE_AMBIGUOUS",
  oneFileRowManyHere: "SWT_OVERWRITE_AMBIGUOUS",
  manyFileRowsOneHere: "SWT_OVERWRITE_AMBIGUOUS",
  duplicateTeamInFile: "SWT_OVERWRITE_AMBIGUOUS",
  duplicateTeamHere: "SWT_OVERWRITE_AMBIGUOUS",
  individualIntoTeam: "SWT_OVERWRITE_KIND_MISMATCH",
  teamIntoIndividual: "SWT_OVERWRITE_KIND_MISMATCH",
  swissIntoRoundRobin: "SWT_OVERWRITE_KIND_MISMATCH",
  roundRobinIntoSwiss: "SWT_OVERWRITE_KIND_MISMATCH",
  boardCount: "SWT_OVERWRITE_KIND_MISMATCH",
  type: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT",
  multiStage: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT",
  converted: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT",
  feed: "SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT",
  noPlayers: "SWT_OVERWRITE_EMPTY",
};

const refusal = (variant: (typeof OVERWRITE_REFUSAL_VARIANTS)[number]): OverwriteRefusal => ({
  code: CODE[variant],
  variant,
  params: { field: "birthDate", value: "x", names: "A, B", name: "A", count: 2, type: "SWISS", fileType: "RR_TEAM", here: 4, file: 6, stages: 2, source: "LICHESS" },
  rows: [
    { side: "file", name: "Crafted,A", pairingNumber: 5 },
    { side: "here", name: "Crafted,A", startingRank: 6 },
  ],
});

describe("renderOverwriteRefusal", () => {
  it("renders every variant in de and en: what was found, the rows, the file expected, what to do", () => {
    for (const messages of [en, de]) {
      const t = translator(messages);
      for (const variant of OVERWRITE_REFUSAL_VARIANTS) {
        const out = renderOverwriteRefusal(refusal(variant), t, (type) => `label:${type}`);
        for (const text of [out.detail, out.expected, out.whatToDo, ...out.rows]) {
          expect(text, variant).not.toMatch(/swtExplain\.|overwrite\.|\{[a-zA-Z]+\}/);
          expect(text.length, variant).toBeGreaterThan(5);
        }
        expect(out.rows).toHaveLength(2);
      }
    }
  });

  it("a name twice on one side gets the advice that fixes that side (the real tandem backups)", () => {
    const t = translator(en);
    const twiceHere = renderOverwriteRefusal(refusal("oneFileRowManyHere"), t, String);
    expect(twiceHere.whatToDo).toMatch(/holds the player twice/);
    const twiceInFile = renderOverwriteRefusal(refusal("manyFileRowsOneHere"), t, String);
    expect(twiceInFile.whatToDo).toMatch(/different names in SwissChess/);
    expect(overwriteRefusalWorkarounds(refusal("oneFileRowManyHere"))).toContain("openPlayers");
    expect(overwriteRefusalWorkarounds(refusal("manyFileRowsOneHere"))).toEqual(["importSwtAsNewTournament"]);
  });
});
