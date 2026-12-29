import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * R9 copy guards for the pre-R1 sort strings (all 31 locales):
 * - no unverified FIDE article numbers ("C.04.x") in user-facing text — the
 *   rule text could not be checked against the handbook, so the strings say
 *   "FIDE rules for Swiss tournaments" instead;
 * - FIDE mode cannot simply be switched off (ACTIVE→NONE is refused; it is
 *   only revoked via break-glass on another blocked action), so the
 *   "unsorted start blocked" texts must not tell the arbiter to revoke it;
 * - sortByHint says what the criterion change affects.
 */
const MESSAGES = resolve(__dirname, "../../../messages");
const KEYS = [
  "pairing.notFideConformNotice",
  "pairing.fideModeBlocksContinue",
  "pairing.sortByHint",
  "pairing.playersNotSorted",
  "pairing.teamOrderNotSorted",
  "pairing.sortCriterionChecked",
  "tournamentApi.fideModeUnsortedStartBlocked",
  "arbiterHelp.players.resortStartingRank",
  "arbiterHelp.teams.sort",
];

function get(bundle: Record<string, unknown>, dotted: string): string {
  return dotted.split(".").reduce<unknown>((n, k) => (n as Record<string, unknown>)?.[k], bundle) as string;
}

const locales = readdirSync(MESSAGES).filter((f) => f.endsWith(".json"));

describe("pre-R1 sort copy", () => {
  for (const file of locales) {
    it(`${file}: no C.04 article numbers`, () => {
      const bundle = JSON.parse(readFileSync(resolve(MESSAGES, file), "utf8"));
      const hits = KEYS.filter((k) => /C\.\s?04/.test(get(bundle, k) ?? ""));
      expect(hits).toEqual([]);
    });
  }

  it("en/de: blocked-start texts do not send the arbiter to 'revoke FIDE mode'", () => {
    for (const [file, word] of [["en.json", /revoke/i], ["de.json", /widerruf/i]] as const) {
      const bundle = JSON.parse(readFileSync(resolve(MESSAGES, file), "utf8"));
      expect(get(bundle, "pairing.fideModeBlocksContinue")).not.toMatch(word);
      expect(get(bundle, "tournamentApi.fideModeUnsortedStartBlocked")).not.toMatch(word);
    }
  });

  it("en/de: sortByHint names what the criterion change affects", () => {
    const en = JSON.parse(readFileSync(resolve(MESSAGES, "en.json"), "utf8"));
    const de = JSON.parse(readFileSync(resolve(MESSAGES, "de.json"), "utf8"));
    expect(get(en, "pairing.sortByHint")).toMatch(/categor/i);
    expect(get(en, "pairing.sortByHint")).toMatch(/tiebreak/i);
    expect(get(de, "pairing.sortByHint")).toMatch(/kategorien/i);
    expect(get(de, "pairing.sortByHint")).toMatch(/Feinwertung/);
  });
});
