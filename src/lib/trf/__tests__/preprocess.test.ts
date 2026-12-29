import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { preprocessAltFormByes } from "../preprocess";

describe("preprocessAltFormByes", () => {
  it("converts alt-form bare dash (Lichess withdrawal) to main-form 0000 - -", () => {
    // P1 round 3 in Aronian fixture has bare dash → after preprocess, parser sees it.
    const text = readFileSync(
      join(__dirname, "fixtures/real/lichess/aronian-2020.trf"),
      "utf-8",
    );
    const trf = parse(preprocessAltFormByes(text));
    expect(trf).not.toBeNull();
    const p1 = trf!.players.find((p) => p.pairingNumber === 1)!;
    const round3 = p1.results.find((r) => r.round === 3);
    expect(round3).toBeDefined();
    expect(round3?.opponentId == null || round3?.opponentId === 0).toBe(true);
    expect(round3?.result).toBe("-");
  });

  it("converts alt-form U (full-point bye) to main-form 0000 - U", () => {
    const text = readFileSync(
      join(__dirname, "fixtures/real/lichess/aronian-2020.trf"),
      "utf-8",
    );
    const trf = parse(preprocessAltFormByes(text));
    const p2 = trf!.players.find((p) => p.pairingNumber === 2)!;
    const round3 = p2.results.find((r) => r.round === 3);
    expect(round3?.result).toBe("U");
  });

  it("leaves played-game slots untouched", () => {
    const text = readFileSync(
      join(__dirname, "fixtures/real/echecs-trf/dutch_2025_C5.trf"),
      "utf-8",
    );
    expect(preprocessAltFormByes(text)).toEqual(text);
  });

  it("does not modify non-001 lines", () => {
    const input = "012 Test\nXXR 3\n001    1      Player                              2400                             1.0          2 w 1\n";
    const out = preprocessAltFormByes(input);
    expect(out.startsWith("012 Test\nXXR 3\n")).toBe(true);
  });

  it("is idempotent", () => {
    const text = readFileSync(
      join(__dirname, "fixtures/real/lichess/aronian-2020.trf"),
      "utf-8",
    );
    const once = preprocessAltFormByes(text);
    const twice = preprocessAltFormByes(once);
    expect(twice).toEqual(once);
  });

  it("does NOT convert played-game result codes (1, 0, =, D, W, L) sitting in alt-form slots", () => {
    // Construct a 109-char line:
    //   indices 0-90  (91 chars): everything before result section, starts with "001 "
    //   indices 91-100 (slot 1): "   2 w 1  " — played round 1 vs P2 white-win
    //   indices 101-108 (slot 2, 8 chars): "       <CODE>" — bare alt-form played-code at slot[7]
    // A bare digit at slot[7] without opponent is nonsensical. The preprocessor must NOT
    // rewrite it to "0000 - <CODE>" (that would change "win" into "win-bye").
    const before = "001    1      Player".padEnd(91, " "); // 91 chars
    const slot1Played = "   2 w 1  "; // 10 chars
    const codes = ["1", "0", "=", "D", "W", "L"] as const;
    for (const code of codes) {
      const slot2Bad = `       ${code}`; // 8 chars: 7 spaces + result char at index 7
      const line = before + slot1Played + slot2Bad;
      expect(line.length).toBe(109);
      expect(line[108]).toBe(code); // result char at slot[7] of slot 2
      const out = preprocessAltFormByes(line);
      expect(out, `played-game code "${code}" must not be converted to bye main-form`).not.toContain(
        `0000 - ${code}`,
      );
    }
  });

  it("converts only the recognised bye/withdrawal codes (+, -, H, U, Z, F)", () => {
    const text = readFileSync(
      join(__dirname, "fixtures/real/lichess/aronian-2020.trf"),
      "utf-8",
    );
    const out = preprocessAltFormByes(text);
    // All known bye codes from Aronian (U for full bye, - for withdrawal) should appear in main form.
    expect(out).toContain("0000 - U");
    expect(out).toContain("0000 - -");
  });
});
