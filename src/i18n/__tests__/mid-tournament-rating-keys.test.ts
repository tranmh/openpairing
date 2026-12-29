import { describe, it, expect } from "vitest";
import en from "../../../messages/en.json";
import de from "../../../messages/de.json";

/**
 * Locks down the i18n keys introduced for mid-tournament rating editing +
 * starting-rank danger-zone. Every key MUST exist in both DE and EN with
 * a non-empty string value, and the obsolete `ratingUpdateBlockedInProgress`
 * key MUST NOT survive in either locale (the 409 path it described is gone).
 *
 * See ~/.claude/plans/tingly-orbiting-starlight.md.
 */

const COMMON_KEYS = [
  "ratingFrozenForPairing",
  "ratingCurrentVsStartTooltip",
  "ratingCurrentTooltip",
  "sortByCurrentRatingNotFideCompliant",
  "regenerateStartingRankBlockedScheduleBound",
];

const PLAYER_KEYS = [
  "natRatingStart",
  "natRatingCurrent",
  "intRatingStart",
  "intRatingCurrent",
  "updatedRatingsAuditNote",
  "resortDangerTitle",
  "resortDangerBody",
  "resortDangerBlockedScheduleBound",
  "resortDangerTypeSlug",
  "resortDangerSlugMismatch",
  "resortDangerConfirmButton",
  "resortSuccess",
  "resortFailed",
];

function get(
  locale: Record<string, unknown>,
  ns: string,
  key: string,
): unknown {
  const namespace = locale[ns];
  if (!namespace || typeof namespace !== "object") return undefined;
  return (namespace as Record<string, unknown>)[key];
}

describe("i18n parity — mid-tournament rating editing keys", () => {
  for (const key of COMMON_KEYS) {
    it(`common.${key} exists in both DE and EN as non-empty strings`, () => {
      const enValue = get(en as Record<string, unknown>, "common", key);
      const deValue = get(de as Record<string, unknown>, "common", key);
      expect(typeof enValue, `en.common.${key}`).toBe("string");
      expect(typeof deValue, `de.common.${key}`).toBe("string");
      expect((enValue as string).length).toBeGreaterThan(0);
      expect((deValue as string).length).toBeGreaterThan(0);
    });
  }

  for (const key of PLAYER_KEYS) {
    it(`player.${key} exists in both DE and EN as non-empty strings`, () => {
      const enValue = get(en as Record<string, unknown>, "player", key);
      const deValue = get(de as Record<string, unknown>, "player", key);
      expect(typeof enValue, `en.player.${key}`).toBe("string");
      expect(typeof deValue, `de.player.${key}`).toBe("string");
      expect((enValue as string).length).toBeGreaterThan(0);
      expect((deValue as string).length).toBeGreaterThan(0);
    });
  }

  it("the obsolete ratingUpdateBlockedInProgress key has been removed", () => {
    expect(get(en as Record<string, unknown>, "common", "ratingUpdateBlockedInProgress")).toBeUndefined();
    expect(get(de as Record<string, unknown>, "common", "ratingUpdateBlockedInProgress")).toBeUndefined();
  });

  it("the obsolete regenerateStartingRankBlockedRoundRobin key has been removed", () => {
    expect(get(en as Record<string, unknown>, "common", "regenerateStartingRankBlockedRoundRobin")).toBeUndefined();
    expect(get(de as Record<string, unknown>, "common", "regenerateStartingRankBlockedRoundRobin")).toBeUndefined();
  });

  it("DE and EN have identical key sets for the player-namespace resort additions", () => {
    // Catch the case where someone adds a key to one locale but forgets the
    // other — common drift cause. We compare presence, not value.
    for (const key of PLAYER_KEYS) {
      const enHas = get(en as Record<string, unknown>, "player", key) !== undefined;
      const deHas = get(de as Record<string, unknown>, "player", key) !== undefined;
      expect(enHas, `en.player.${key} presence`).toBe(deHas);
    }
  });
});
