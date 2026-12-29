import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Track C — Seniors manual custom-input form.
 *
 * The CategoryConfig component already exposes a custom name+year form for
 * AGE (youth) and a custom name+rating form for RATING categories, but the
 * AGE_MIN (Seniors) section ends after the preset buttons (S50, S65), so
 * arbiters can't add an arbitrary senior class (e.g. S70, S55) from the UI
 * — even though the schema, Zod validation, and predicate already support it.
 *
 * The repo has no jsdom test environment, so we follow the established
 * pattern in this folder: source-text scans + isolated logic checks.
 */

const SRC = readFileSync(
  resolve(__dirname, "..", "category-config.tsx"),
  "utf8",
);

/**
 * Walk braces from a starting offset to find the matching closing brace.
 * Used to slice a single function body out of the source.
 */
function sliceBracedBlock(source: string, startIdx: number): string {
  const open = source.indexOf("{", startIdx);
  if (open < 0) throw new Error("no opening brace after startIdx");
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  throw new Error("unbalanced braces");
}

describe("CategoryConfig — seniors custom form (state)", () => {
  it("declares a customSeniorName state hook", () => {
    expect(SRC).toMatch(
      /\[customSeniorName,\s*setCustomSeniorName\]\s*=\s*useState\(["']{2}\)/,
    );
  });

  it("declares a customSeniorYear state hook", () => {
    expect(SRC).toMatch(
      /\[customSeniorYear,\s*setCustomSeniorYear\]\s*=\s*useState\(["']{2}\)/,
    );
  });
});

describe("CategoryConfig — addCustomSenior() handler", () => {
  function getAddCustomSeniorBody(): string {
    const fnMatch = SRC.match(/function\s+addCustomSenior\s*\(\s*\)/);
    if (!fnMatch || fnMatch.index === undefined) {
      throw new Error("addCustomSenior() is not defined");
    }
    return sliceBracedBlock(SRC, fnMatch.index);
  }

  it("is defined", () => {
    expect(SRC).toMatch(/function\s+addCustomSenior\s*\(\s*\)/);
  });

  it("calls addItem with type AGE_MIN, the trimmed name, and the parsed year as maxValue", () => {
    const body = getAddCustomSeniorBody();
    // The addItem call must use the AGE_MIN discriminator. We accept either
    // an inline object literal or a variable, but the body must clearly map
    // to {type: "AGE_MIN", name, maxValue: year}.
    expect(body).toMatch(/addItem\s*\(\s*\{[\s\S]*?type:\s*["']AGE_MIN["'][\s\S]*?\}\s*\)/);
    expect(body).toMatch(/name(?:\s*,|\s*:\s*name)/);
    expect(body).toMatch(/maxValue:\s*year/);
  });

  it("rejects empty / NaN year (mirrors addCustomAge)", () => {
    const body = getAddCustomSeniorBody();
    expect(body).toMatch(/isNaN\s*\(\s*year\s*\)/);
  });

  it("rejects a duplicate senior name (mirrors addCustomAge's dedupe)", () => {
    const body = getAddCustomSeniorBody();
    // Must consult the existing seniorNames Set built earlier in the component.
    expect(body).toMatch(/seniorNames\.has\s*\(\s*name\s*\)/);
  });

  it("rejects a birth year < 1920 or > current year", () => {
    const body = getAddCustomSeniorBody();
    // Lower bound: 1920 (oldest plausible competitive senior birth year).
    expect(body).toMatch(/year\s*<\s*1920/);
    // Upper bound: not in the future. Accept either a literal `new Date().getFullYear()`
    // or a `getFullYear()` call somewhere on the upper-bound check.
    expect(body).toMatch(/year\s*>\s*(?:new\s+Date\s*\(\s*\)\.)?getFullYear\s*\(\s*\)/);
  });

  it("trims the name input before validation/addItem (mirrors addCustomAge)", () => {
    const body = getAddCustomSeniorBody();
    expect(body).toMatch(/customSeniorName\.trim\s*\(\s*\)/);
  });

  it("clears the name + year inputs after a successful add (mirrors addCustomAge)", () => {
    const body = getAddCustomSeniorBody();
    expect(body).toMatch(/setCustomSeniorName\(\s*["']{2}\s*\)/);
    expect(body).toMatch(/setCustomSeniorYear\(\s*["']{2}\s*\)/);
  });
});

describe("CategoryConfig — seniors custom form (markup)", () => {
  /**
   * Slice the Senior Age Groups <Card>...</Card> block so we don't see the
   * youth form's inputs/buttons. The card header uses t("seniorAgeGroups").
   */
  function getSeniorCardBlock(): string {
    const headerIdx = SRC.indexOf('t("seniorAgeGroups")');
    if (headerIdx < 0) {
      throw new Error("could not find seniorAgeGroups header marker");
    }
    // Walk back to the enclosing <Card>.
    const cardStart = SRC.lastIndexOf("<Card>", headerIdx);
    if (cardStart < 0) throw new Error("no <Card> precedes seniorAgeGroups header");
    const cardEnd = SRC.indexOf("</Card>", headerIdx);
    if (cardEnd < 0) throw new Error("no </Card> follows seniorAgeGroups header");
    return SRC.slice(cardStart, cardEnd + "</Card>".length);
  }

  it("renders a name input bound to customSeniorName / setCustomSeniorName", () => {
    const block = getSeniorCardBlock();
    expect(block).toMatch(/value=\{customSeniorName\}/);
    expect(block).toMatch(/onChange=\{\(e\)\s*=>\s*setCustomSeniorName\(e\.target\.value\)\}/);
  });

  it("renders a year input bound to customSeniorYear / setCustomSeniorYear", () => {
    const block = getSeniorCardBlock();
    expect(block).toMatch(/value=\{customSeniorYear\}/);
    expect(block).toMatch(/onChange=\{\(e\)\s*=>\s*setCustomSeniorYear\(e\.target\.value\)\}/);
  });

  it("renders an Add button wired to addCustomSenior", () => {
    const block = getSeniorCardBlock();
    expect(block).toMatch(/onClick=\{addCustomSenior\}/);
  });
});
