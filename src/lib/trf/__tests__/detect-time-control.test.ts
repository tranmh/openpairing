import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, type Tournament as TrfTournament } from "@echecs/trf";
import { detectTimeControlType } from "../detect-time-control";
import { preprocessAltFormByes } from "../preprocess";

const FIXTURES = join(__dirname, "fixtures/real/swisschess");

const loadAndParse = (file: string): TrfTournament => {
  const text = readFileSync(join(FIXTURES, file), "utf-8");
  const trf = parse(preprocessAltFormByes(text));
  if (!trf) throw new Error(`Parse failed for ${file}`);
  return trf;
};

const stub = (overrides: Partial<TrfTournament> = {}): TrfTournament => ({
  players: [],
  rounds: 0,
  version: "TRF26",
  ...overrides,
});

describe("detectTimeControlType — keyword detection", () => {
  it("returns BLITZ when 'Blitz' appears in the tournament name", () => {
    expect(detectTimeControlType(stub({ name: "Some Cool Blitz Open" }))).toBe("BLITZ");
  });

  it("returns RAPID when 'Rapid' appears in the tournament name", () => {
    expect(detectTimeControlType(stub({ name: "FIDE Rapid Trophy 2025" }))).toBe("RAPID");
  });

  it("returns RAPID when 'Schnellschach' appears in comments", () => {
    expect(
      detectTimeControlType(stub({ comments: ["Vereins-Schnellschach 2025"] })),
    ).toBe("RAPID");
  });

  it("prefers BLITZ over RAPID when both keywords appear (Blitz check runs first)", () => {
    expect(
      detectTimeControlType(stub({ name: "Rapid + Blitz Combi", comments: ["Blitz day 2"] })),
    ).toBe("BLITZ");
  });

  it("matches keywords case-insensitively", () => {
    expect(detectTimeControlType(stub({ name: "blitzturnier" }))).toBe("BLITZ");
    expect(detectTimeControlType(stub({ comments: ["RAPID Open"] }))).toBe("RAPID");
  });

  it("does not match 'Schnell' alone (avoids false positives in unrelated German prose)", () => {
    // No keyword, no parseable time → STANDARD fallback.
    expect(detectTimeControlType(stub({ name: "Schnell-Turnier" }))).toBe("STANDARD");
  });

  it("does not match 'rapid' as a substring inside another word", () => {
    expect(detectTimeControlType(stub({ name: "Therapidemic Cup" }))).toBe("STANDARD");
  });

  it("does not match 'blitz' as a substring inside another word", () => {
    expect(detectTimeControlType(stub({ name: "Sturmblitzableiter Open" }))).toBe("STANDARD");
  });
});

describe("detectTimeControlType — numeric detection (FIDE thresholds)", () => {
  it("parses chess notation 5'+ 2'' as BLITZ (5 + 2 = 7 min)", () => {
    expect(detectTimeControlType(stub({ timeControl: "5'+ 2''" }))).toBe("BLITZ");
  });

  it("parses chess notation 10' + 2'' as RAPID (10 + 2 = 12 min)", () => {
    expect(detectTimeControlType(stub({ timeControl: "10' + 2''" }))).toBe("RAPID");
  });

  it("parses German 'all/3Min.+2Sek./Zug' as BLITZ (3 + 2 = 5 min)", () => {
    expect(detectTimeControlType(stub({ timeControl: "all/3Min.+2Sek./Zug" }))).toBe("BLITZ");
  });

  it("parses German 'all/12Min.' alone as RAPID (12 + 0 = 12 min)", () => {
    expect(detectTimeControlType(stub({ timeControl: "all/12Min." }))).toBe("RAPID");
  });

  it("combines 122 base with 005 increment when 122 has no increment", () => {
    // 12 Min. + 3 Sek. = 15 → RAPID, with the increment coming from 005.
    expect(
      detectTimeControlType(
        stub({
          timeControl: "all/12Min.",
          comments: ["+ 3 Sekunden pro Zug"],
        }),
      ),
    ).toBe("RAPID");
  });

  it("classifies 90 + 30 (classical) as STANDARD", () => {
    expect(
      detectTimeControlType(stub({ timeControl: "90 Min. + 30 Sek. pro Zug" })),
    ).toBe("STANDARD");
  });

  it("classifies exactly 10 base minutes (no increment) as BLITZ (FIDE Appendix B: ≤ 10 min)", () => {
    expect(detectTimeControlType(stub({ timeControl: "10 Min." }))).toBe("BLITZ");
  });

  it("classifies 11 base minutes as RAPID (just above the Blitz boundary)", () => {
    expect(detectTimeControlType(stub({ timeControl: "11 Min." }))).toBe("RAPID");
  });

  it("classifies 59 base minutes as RAPID (just below the Standard boundary)", () => {
    expect(detectTimeControlType(stub({ timeControl: "59 Min." }))).toBe("RAPID");
  });

  it("classifies exactly 60 estimated minutes as STANDARD (FIDE Appendix A: Rapid is < 60 min)", () => {
    expect(detectTimeControlType(stub({ timeControl: "60 Min." }))).toBe("STANDARD");
  });

  it("ignores 0-minute matches (e.g. SwissChess 'alle/0,2' code) and falls back to comments", () => {
    expect(
      detectTimeControlType(
        stub({
          timeControl: "alle/0,2",
          comments: ["12 Minuten plus 3 Sekunden pro Zug"],
        }),
      ),
    ).toBe("RAPID");
  });

  it("falls back to STANDARD when no keyword and no parseable minutes are present", () => {
    expect(detectTimeControlType(stub({}))).toBe("STANDARD");
    expect(detectTimeControlType(stub({ timeControl: "alle/0,2" }))).toBe("STANDARD");
  });

  it("does not match '5' followed immediately by another digit as 5 minutes", () => {
    // "52" (e.g. version 9.52) should not be read as "5 minutes".
    expect(
      detectTimeControlType(stub({ timeControl: "(9.52) / FIDE-Mode: NO" })),
    ).toBe("STANDARD");
  });
});

describe("detectTimeControlType — real swisschess fixtures", () => {
  const cases: Array<{ file: string; expected: "BLITZ" | "RAPID" }> = [
    { file: "1. Altbacher Sommerschach Turnier Blitz.TRF", expected: "BLITZ" },
    { file: "1. Altbacher Sommerschach Turnier Rapid.TRF", expected: "RAPID" },
    { file: "Rapid Göppingen 2025.TRF", expected: "RAPID" },
    { file: "SVA-Masters_2025-02-07_Blitz.TRF", expected: "BLITZ" },
    { file: "SVA-Masters_2025-07-12_Rapid.TRF", expected: "RAPID" },
    { file: "SVA-Masters-Finale-2526_KO-Platzierung Blitz.TRF", expected: "BLITZ" },
    { file: "SVA-Masters-Finale-2526_KO-Platzierung Rapid.TRF", expected: "RAPID" },
    { file: "SVA-Masters-Finale-2526_KO-Winner Blitz.TRF", expected: "BLITZ" },
    { file: "SVA-Masters-Finale-2526_KO-Winner Rapid.TRF", expected: "RAPID" },
    { file: "SVA-Masters-Finale-2526_Vorgruppen Blitz.TRF", expected: "BLITZ" },
    { file: "SVA-Masters-Finale-2526_Vorgruppen Rapid.TRF", expected: "RAPID" },
  ];

  for (const { file, expected } of cases) {
    it(`${file} → ${expected}`, () => {
      const trf = loadAndParse(file);
      expect(detectTimeControlType(trf)).toBe(expected);
    });
  }
});
