import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * PrizeConfig (prize-config.tsx) had zero test coverage beyond the extracted
 * save-handler (prize-config-save.test.ts). This pins the component's own
 * row-editing logic: addRow's next-place computation (incl. the 0-row
 * boundary, per CLAUDE.md's H1 "boundary inputs" checklist item), removeRow,
 * updateRow's field-keyed update, and that the component relies on the
 * enclosing tournament-form.tsx <fieldset disabled={readOnly}> for read-only
 * gating rather than carrying its own readOnly prop (cross-referenced by the
 * "tab panels rendered inside the readOnly fieldset" describe block in
 * readonly-gating.test.ts).
 *
 * No jsdom/@testing-library/react configured — source-text scan, following
 * this folder's established pattern (see convert-type-button.test.ts header).
 */

const SRC = readFileSync(join(__dirname, "..", "prize-config.tsx"), "utf-8");

function sliceFn(source: string, marker: RegExp): string {
  const m = source.match(marker);
  expect(m, `marker not found: ${marker}`).not.toBeNull();
  const start = m!.index!;
  const braceStart = source.indexOf("{", start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error("unbalanced braces");
}

describe("PrizeConfig — addRow", () => {
  const body = sliceFn(SRC, /function addRow\(\) /);

  it("starts at place 1 on the 0-row boundary (Math.max on an empty array would be -Infinity)", () => {
    expect(body).toMatch(
      /const nextPlace = prizes\.length > 0 \? Math\.max\(\.\.\.prizes\.map\(\(p\) => p\.place\)\) \+ 1 : 1;/,
    );
  });

  it("seeds a new row with amount 0, not undefined/NaN", () => {
    expect(body).toMatch(/setPrizes\(\[\.\.\.prizes, \{ place: nextPlace, amount: 0 \}\]\);/);
  });
});

describe("PrizeConfig — removeRow", () => {
  const body = sliceFn(SRC, /function removeRow\(index: number\) /);

  it("removes by array index, not by place value (rows may be reordered/edited so index != place - 1)", () => {
    expect(body).toMatch(/setPrizes\(prizes\.filter\(\(_, i\) => i !== index\)\);/);
  });
});

describe("PrizeConfig — updateRow", () => {
  const body = sliceFn(
    SRC,
    /function updateRow\(index: number, field: "place" \| "amount", value: number\) /,
  );

  it("updates only the targeted field on the targeted row, leaving siblings untouched", () => {
    expect(body).toMatch(/const updated = \[\.\.\.prizes\];/);
    expect(body).toMatch(
      /updated\[index\] = \{ \.\.\.updated\[index\], \[field\]: value \};/,
    );
  });
});

describe("PrizeConfig — input coercion (boundary inputs)", () => {
  it("place input floors invalid/blank entries to 1, never 0 or NaN (place is 1-indexed)", () => {
    expect(SRC).toMatch(
      /onChange=\{\(e\) => updateRow\(idx, "place", parseInt\(e\.target\.value\) \|\| 1\)\}/,
    );
  });

  it("amount input floors invalid/blank entries to 0, never NaN, and accepts 0.01 steps", () => {
    expect(SRC).toMatch(
      /onChange=\{\(e\) => updateRow\(idx, "amount", parseFloat\(e\.target\.value\) \|\| 0\)\}/,
    );
    expect(SRC).toMatch(/step=\{0\.01\}/);
  });

  it("place input rejects negative values at the HTML level (min=1) and amount rejects negative (min=0)", () => {
    const placeInputIdx = SRC.indexOf('updateRow(idx, "place"');
    const amountInputIdx = SRC.indexOf('updateRow(idx, "amount"');
    const placeBlock = SRC.slice(Math.max(0, placeInputIdx - 200), placeInputIdx);
    const amountBlock = SRC.slice(Math.max(0, amountInputIdx - 200), amountInputIdx);
    expect(placeBlock).toMatch(/min=\{1\}/);
    expect(amountBlock).toMatch(/min=\{0\}/);
  });
});

describe("PrizeConfig — save wiring", () => {
  const body = sliceFn(SRC, /async function savePrizes\(\) /);

  it("replaces local state with the server's returned (persisted) rows on success, not just flipping a flag", () => {
    expect(body).toMatch(/if \(result\.ok\) \{\s*setPrizes\(result\.data\);/);
  });

  it("surfaces a translated error toast on failure with a fallback message", () => {
    expect(body).toMatch(/toast\.error\(result\.message \|\| t\("failedToSave"\)\);/);
  });

  it("always clears the saving flag in a finally block, even if savePrizeConfig throws", () => {
    expect(body).toMatch(/finally \{\s*setSaving\(false\);\s*\}/);
  });

  it("disables the Save button while saving", () => {
    expect(SRC).toMatch(/<Button size="sm" onClick=\{savePrizes\} disabled=\{saving\}>/);
  });
});

describe("PrizeConfig — no independent readOnly gating (relies on parent fieldset)", () => {
  it("declares no readOnly prop of its own", () => {
    expect(SRC).not.toMatch(/readOnly/);
  });

  it("every mutating control is a native form element (Input/Select/Button) that a disabled <fieldset> can gate", () => {
    // addRow/removeRow/savePrizes are all wired via <Button onClick>, and the
    // row fields via <Input>/<Select> — none behind a raw onClick div or a
    // custom widget that would escape `<fieldset disabled>` the way TipTap's
    // contenteditable does in description-editor.tsx.
    expect(SRC).not.toMatch(/onClick=\{[^}]*\}[^>]*>\s*<div/);
  });
});

describe("PrizeConfig — currency Select renders raw currency codes (no translation needed, so no items= map required)", () => {
  it("SelectItem children are the bare currency code, matching the trigger fallback when items= is absent", () => {
    expect(SRC).toMatch(/\{CURRENCIES\.map\(\(c\) => \(\s*<SelectItem key=\{c\} value=\{c\}>\{c\}<\/SelectItem>/);
  });
});
