import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// SeedingEditor's ratingFor/applyByRating/randomize helpers, scanned in the
// source (allowlisted in src/test/source-text-allowlist.json). The mounted
// editor is driven in view-behaviour/read-only.test.tsx (readOnly gating, "by
// rating" then save, new server props replacing a local reordering); a new
// test drives it there through the component harness instead of scanning.

const source = readFileSync(resolve(__dirname, "..", "seeding-editor.tsx"), "utf8");

function extractArrowBlock(assignedName: string): string {
  // Matches `const NAME = (...) => { ... }` or `const NAME = (...) =>\n    ...;`
  const marker = `const ${assignedName} = `;
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`could not find ${marker}`);
  const braceStart = source.indexOf("{", start);
  const semiBeforeBrace = source.indexOf(";", start);
  if (braceStart === -1 || (semiBeforeBrace !== -1 && semiBeforeBrace < braceStart)) {
    // Single-expression arrow (no braces) — grab up to the terminating `;`.
    return source.slice(start, semiBeforeBrace + 1);
  }
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces scanning ${assignedName}`);
}

describe("SeedingEditor rating preference", () => {
  test("ratingFor reads ratingNational for DWZ preference, ratingInternational otherwise (FIDE default)", () => {
    const block = extractArrowBlock("ratingFor");
    expect(block).toMatch(
      /ratingPreference === "DWZ" \? p\.ratingNational : p\.ratingInternational/,
    );
  });
});

describe("SeedingEditor applyByRating", () => {
  test("sorts descending by the preference-aware rating (highest seed first), not ascending", () => {
    const block = extractArrowBlock("applyByRating");
    expect(block).toMatch(/\.sort\(\(a, b\) => ratingFor\(b\) - ratingFor\(a\)\)/);
  });

  test("uses the functional setState form (reads the latest players, not a stale closure)", () => {
    const block = extractArrowBlock("applyByRating");
    expect(block).toMatch(/setPlayers\(\(prev\) =>/);
  });
});

describe("SeedingEditor randomize", () => {
  test("uses a Fisher-Yates shuffle over the full array (loop from length-1 down to 1, inclusive random index)", () => {
    const block = extractArrowBlock("randomize");
    expect(block).toMatch(/for \(let i = next\.length - 1; i > 0; i--\)/);
    expect(block).toMatch(/const j = Math\.floor\(Math\.random\(\) \* \(i \+ 1\)\)/);
    expect(block).toMatch(/\[next\[i\], next\[j\]\] = \[next\[j\], next\[i\]\];/);
  });

  test("copies the array before shuffling (does not mutate `prev` in place)", () => {
    const block = extractArrowBlock("randomize");
    expect(block).toMatch(/const next = \[\.\.\.prev\];/);
  });
});

describe("SeedingEditor onDragEnd", () => {
  test("no-op when dropped outside a droppable or dropped on itself", () => {
    const block = extractArrowBlock("onDragEnd");
    expect(block).toMatch(/if \(!over \|\| active\.id === over\.id\) return;/);
  });

  test("no-op (returns prev unchanged) if either dragged id can't be found in the current list", () => {
    // Guards against a stale drag event racing a concurrent players update.
    const block = extractArrowBlock("onDragEnd");
    expect(block).toMatch(/if \(oldIdx < 0 \|\| newIdx < 0\) return prev;/);
  });
});
