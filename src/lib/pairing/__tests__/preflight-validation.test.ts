import { describe, it, expect } from "vitest";
import {
  validatePairingInput,
  formatPreflightError,
} from "../preflight-validation";

describe("validatePairingInput", () => {
  it("returns null when all players have valid ratings", () => {
    const result = validatePairingInput(
      [
        { id: "p1", rating: 1500 },
        { id: "p2", rating: 1600 },
      ],
      "NATIONAL_RATING",
      [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
      ]
    );
    expect(result).toBeNull();
  });

  it("returns structured error when some players have rating 0", () => {
    const result = validatePairingInput(
      [
        { id: "p1", rating: 1500 },
        { id: "p2", rating: 0 },
        { id: "p3", rating: 0 },
      ],
      "NATIONAL_RATING",
      [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
        { id: "p3", name: "Charlie" },
      ]
    );
    expect(result).not.toBeNull();
    expect(result!.code).toBe("NO_RATING_FOR_DISPLAY");
    expect(result!.count).toBe(2);
    expect(result!.sortingDisplay).toBe("NATIONAL_RATING");
    expect(result!.affectedNames).toEqual(["Bob", "Charlie"]);
    expect(result!.remainingCount).toBe(0);
  });

  it("returns error when a player has negative rating", () => {
    const result = validatePairingInput(
      [
        { id: "p1", rating: -100 },
        { id: "p2", rating: 1600 },
      ],
      "INTERNATIONAL_RATING",
      [
        { id: "p1", name: "Alice" },
        { id: "p2", name: "Bob" },
      ]
    );
    expect(result).not.toBeNull();
    expect(result!.count).toBe(1);
    expect(result!.sortingDisplay).toBe("INTERNATIONAL_RATING");
    expect(result!.affectedNames).toEqual(["Alice"]);
  });

  it("caps player names at 5 and surfaces the remaining count", () => {
    const players = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i}`,
      rating: 0,
    }));
    const rawPlayers = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i}`,
      name: `Player ${i}`,
    }));

    const result = validatePairingInput(players, "NATIONAL_RATING", rawPlayers);
    expect(result).not.toBeNull();
    expect(result!.count).toBe(8);
    expect(result!.affectedNames).toHaveLength(5);
    expect(result!.remainingCount).toBe(3);
  });

  it("returns the raw id when a player is missing from rawPlayers (defensive)", () => {
    const result = validatePairingInput(
      [{ id: "ghost", rating: 0 }],
      "NATIONAL_RATING",
      []
    );
    expect(result!.affectedNames).toEqual(["ghost"]);
  });
});

describe("formatPreflightError", () => {
  // Stub translators that mimic next-intl's signature. We don't depend on
  // the real ICU resolver — just confirm keys + values are passed through.
  const tPairing = (key: string, values?: Record<string, string | number>) =>
    values ? `${key}::${JSON.stringify(values)}` : key;
  const tSortingDisplay = (
    key: string,
    values?: Record<string, string | number>,
  ) => (values ? `<${key}::${JSON.stringify(values)}>` : `<${key}>`);

  it("translates the message and a single details line", () => {
    const out = formatPreflightError(
      {
        code: "NO_RATING_FOR_DISPLAY",
        count: 3,
        sortingDisplay: "NATIONAL_RATING",
        affectedNames: ["Alice", "Bob", "Charlie"],
        remainingCount: 0,
      },
      tPairing,
      tSortingDisplay,
      "FIDE_STANDARD",
    );

    expect(out.error).toContain("preflightNoRating");
    // The label resolves through the sortingDisplay translator with fideType
    // forwarded (the inner JSON is escaped inside the outer one):
    expect(out.error).toContain("NATIONAL_RATING");
    expect(out.error).toContain("FIDE_STANDARD");
    // …and the count is forwarded so ICU plurals can fire.
    expect(out.error).toContain('"count":3');
    expect(out.details).toEqual([
      'preflightNoRatingAffected::{"names":"Alice, Bob, Charlie"}',
    ]);
  });

  it("uses the *More variant when remainingCount > 0", () => {
    const out = formatPreflightError(
      {
        code: "NO_RATING_FOR_DISPLAY",
        count: 8,
        sortingDisplay: "INTERNATIONAL_RATING",
        affectedNames: ["A", "B", "C", "D", "E"],
        remainingCount: 3,
      },
      tPairing,
      tSortingDisplay,
      "FIDE_BLITZ",
    );

    expect(out.details[0]).toContain("preflightNoRatingAffectedMore");
    expect(out.details[0]).toContain('"remaining":3');
    expect(out.details[0]).toContain('"names":"A, B, C, D, E"');
  });

  it("forwards fideType to the sortingDisplay translator so the label spells out Blitz/Rapid/Standard", () => {
    const out = formatPreflightError(
      {
        code: "NO_RATING_FOR_DISPLAY",
        count: 1,
        sortingDisplay: "INTERNATIONAL_RATING",
        affectedNames: ["Zoe"],
        remainingCount: 0,
      },
      tPairing,
      tSortingDisplay,
      "FIDE_BLITZ",
    );

    expect(out.error).toContain("FIDE_BLITZ");
  });

  it("carries code, count and the affected names so the client can key its unrated-lottery dialog off them", () => {
    const noRating = formatPreflightError(
      {
        code: "NO_RATING_FOR_DISPLAY",
        count: 4,
        sortingDisplay: "NATIONAL_RATING",
        affectedNames: ["A", "B", "C", "D"],
        remainingCount: 0,
      },
      tPairing,
      tSortingDisplay,
      "FIDE_STANDARD",
    );
    expect(noRating).toMatchObject({
      code: "NO_RATING_FOR_DISPLAY",
      count: 4,
      affectedNames: ["A", "B", "C", "D"],
    });

    const misconfigured = formatPreflightError(
      {
        code: "BLANKET_DEFAULT_NOT_CONFIGURED",
        count: 1,
        sortingDisplay: "NATIONAL_RATING",
        affectedNames: ["Zoe"],
        remainingCount: 0,
      },
      tPairing,
      tSortingDisplay,
      "FIDE_STANDARD",
    );
    expect(misconfigured).toMatchObject({
      code: "BLANKET_DEFAULT_NOT_CONFIGURED",
      count: 1,
      affectedNames: ["Zoe"],
    });
  });
});
