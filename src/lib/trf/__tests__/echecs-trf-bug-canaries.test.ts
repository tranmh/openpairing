import { describe, it, expect } from "vitest";
import { parse, stringify } from "@echecs/trf";

/**
 * CANARY TESTS for known bugs in the third-party `@echecs/trf` library.
 *
 * Each test asserts the library's CURRENT (incorrect) behaviour. They exist so
 * that if a future version of `@echecs/trf` fixes the bug, these tests FAIL and
 * tell us our local workaround is now redundant (and may even double-correct).
 *
 * When one fails after a dependency bump:
 *   1. Confirm the upstream fix in the new version.
 *   2. Remove the corresponding workaround named in the failing test.
 *   3. Delete that canary.
 *
 * Both bugs are an off-by-one in the player record's column handling: the FIDE
 * TRF16 spec (C.04 Annex-2) fixes the FIDE number to columns 58-68 and the
 * birth date to columns 70-79.
 */
describe("@echecs/trf upstream bug canaries", () => {
  // Build a spec-correct 001 player line by exact column placement, so this
  // canary depends only on the library — not on our own exporter.
  function specPlayerLine(opts: {
    fideId: string;
    birthDate: string;
  }): string {
    const a = Array<string>(89).fill(" ");
    const put = (start: number, text: string) => {
      for (let i = 0; i < text.length; i++) a[start + i] = text[i]!;
    };
    put(0, "001");
    put(4, "1".padStart(4)); // starting rank (cols 5-8)
    put(14, "Doe, John"); // name (cols 15-47)
    put(48, "2000".padStart(4)); // rating (cols 49-52)
    put(53, "GER"); // federation (cols 54-56)
    put(57, opts.fideId.padStart(11)); // FIDE number (cols 58-68, right-just.)
    put(69, opts.birthDate.padEnd(10)); // birth date (cols 70-79)
    put(80, "0.0".padStart(4)); // points (cols 81-84)
    put(85, "1".padStart(4)); // rank (cols 86-89)
    return a.join("");
  }

  it("CANARY: stringify left-justifies fideId in a 12-wide field and shifts birthDate to cols 71-80", () => {
    const out = stringify({
      version: "TRF16",
      rounds: 1,
      players: [
        {
          pairingNumber: 1,
          name: "Doe, John",
          rating: 2000,
          fideId: "1234567",
          federation: "GER",
          birthDate: "1990/11/30",
          sex: "m",
          points: 0,
          rank: 1,
          results: [],
        },
      ],
    });
    const line = out.split("\n").find((l) => l.startsWith("001"))!;
    // Spec: fideId right-justified in cols 58-68. Lib: left-justified, 12 wide.
    expect(line.slice(57, 69)).toBe("1234567     ");
    // Spec: birthDate in cols 70-79. Lib: shifted one column right (71-80).
    expect(line.slice(70, 80)).toBe("1990/11/30");
    // → If this fails, stringify was fixed upstream. Remove the
    //   fixPlayerLineColumns() workaround in src/lib/export/trf-export.ts.
  });

  it("CANARY: parse reads birthDate from cols 71-80, dropping the leading year digit", () => {
    const line = specPlayerLine({ fideId: "1503014", birthDate: "1990/11/30" });
    const parsed = parse(line)!;
    const p = parsed.players[0]!;
    // fideId still round-trips (its reader window trims the spec value fine)...
    expect(p.fideId).toBe("1503014");
    // ...but the spec-positioned birth date loses its leading digit.
    expect(p.birthDate).toBe("990/11/30");
    // → If this fails, parse was fixed upstream. Remove the
    //   correctParsedBirthDates() workaround in src/lib/trf/correct-birthdate.ts.
  });
});
