import { describe, it, expect } from "vitest";
import de from "../../../../messages/de.json";
import en from "../../../../messages/en.json";
import { TIEBREAK_ABBREVIATIONS } from "@/lib/tiebreak/types";
import { tiebreakLabelKey, tiebreakName } from "@/lib/tiebreak/label-key";

/**
 * The tiebreak names of the kiosk's legend (team leagues, Phase 6 item 8):
 * every key `tiebreakLabelKey` names exists under `tiebreak.labels` in the
 * hand-authored bundles; a type without one falls back to its English label.
 */
describe("tiebreakLabelKey", () => {
  it("every mapped key exists in de and en", () => {
    for (const type of Object.keys(TIEBREAK_ABBREVIATIONS)) {
      const key = tiebreakLabelKey(type);
      if (!key) continue;
      expect(de.tiebreak.labels, `${type} → ${key}`).toHaveProperty(key);
      expect(en.tiebreak.labels, `${type} → ${key}`).toHaveProperty(key);
    }
  });

  it("the league tiebreaks are named in German", () => {
    const t = (key: string) => (de.tiebreak.labels as Record<string, string>)[key];
    expect(tiebreakName({ type: "TEAM_GAME_POINTS", abbreviation: "GP" }, t)).toBe("Brettpunkte");
    expect(tiebreakName({ type: "TEAM_BERLIN", abbreviation: "BCT" }, t)).toBe("Berliner Wertung (Mannschaft)");
    expect(tiebreakName({ type: "BUCHHOLZ_CUT1", abbreviation: "BuC1" }, t)).toBe("Buchholz Cut 1");
  });

  it("a type without a key: the English label, else the abbreviation", () => {
    const t = () => "never";
    expect(tiebreakName({ type: "SUM_BUCHHOLZ_VARIABLE", abbreviation: "BucS" }, t)).toBe("Sum of Buchholz");
    expect(tiebreakName({ type: "toString", abbreviation: "X" }, t)).toBe("X");
  });
});
