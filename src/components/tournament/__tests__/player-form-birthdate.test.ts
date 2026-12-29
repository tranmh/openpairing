import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { playerFormSchema, normalizeBirthDate } from "@/lib/validations/player";

/**
 * Bug #2 — birth year not saved, app demanded a full date.
 *
 * Root cause was `<Input type="date">`, which forces a YYYY-MM-DD value and
 * makes a bare year ("1966") unenterable. The fix switches the field to a
 * free-text input that accepts a year-only value, validated by the Zod schema
 * and normalized to YYYY-01-01 on persist.
 *
 * No jsdom in this repo → source-text scan (matching the folder convention) +
 * schema round-trip logic checks.
 */

const SRC = readFileSync(
  resolve(__dirname, "..", "player-form.tsx"),
  "utf8",
);

describe("player-form.tsx birthDate field", () => {
  it("no longer forces a rigid date picker (type=\"date\")", () => {
    const birthBlock = SRC.slice(
      SRC.indexOf('id="birthDate"'),
      SRC.indexOf('id="birthDate"') + 300,
    );
    expect(birthBlock).not.toMatch(/type="date"/);
    expect(birthBlock).toMatch(/type="text"/);
  });

  it("registers the birthDate field on the form", () => {
    expect(SRC).toMatch(/register\("birthDate"\)/);
  });

  it("surfaces the birthDate validation error to the user", () => {
    expect(SRC).toMatch(/errors\.birthDate/);
  });
});

describe("birthDate value is preserved through validate + normalize", () => {
  it("keeps a year-only value as entered and normalizes to Jan 1", () => {
    const parsed = playerFormSchema.parse({ name: "P1", birthDate: "1966" });
    expect(parsed.birthDate).toBe("1966");
    const dt = normalizeBirthDate(parsed.birthDate);
    expect(dt).not.toBeNull();
    expect(dt!.toISOString().slice(0, 10)).toBe("1966-01-01");
  });

  it("keeps a full date intact through normalize", () => {
    const parsed = playerFormSchema.parse({ name: "P1", birthDate: "1966-03-21" });
    const dt = normalizeBirthDate(parsed.birthDate);
    expect(dt!.toISOString().slice(0, 10)).toBe("1966-03-21");
  });

  it("normalizes empty/undefined to null (cleared field)", () => {
    expect(normalizeBirthDate("")).toBeNull();
    expect(normalizeBirthDate(undefined)).toBeNull();
  });
});
