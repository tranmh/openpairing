import { describe, it, expect } from "vitest";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources } from "@/test/read-component-sources";

/**
 * Static-analysis guard for the KO Select trigger-label regression.
 *
 * Base UI's <Select.Root> exposes an `items={{ [value]: label }}` prop that
 * <Select.Value /> consults to render the trigger label. Without `items`, the
 * trigger falls back to the raw value string ("SINGLE_ELIMINATION",
 * "BY_RATING") even though the dropdown options translate correctly.
 *
 * Every other Select in tournament-form.tsx passes `items={...}` (lines 144,
 * 239, 316, 339, 358, 488). The two KO Selects (Turnierformat / Setzliste)
 * regressed and shipped without it.
 *
 * Beyond presence, this test enforces *coverage*: each `items={...}` map must
 * contain a key for every `<SelectItem value="...">` child. That way, anyone
 * adding a new SelectItem can't forget to extend the items map.
 */

const source = readComponentSources("src/components/tournament/tournament-form.tsx");

type SelectBlock = {
  field: string;
  expectedValues: string[];
};

const KO_SELECTS: SelectBlock[] = [
  { field: "koBracketFormat", expectedValues: ["SINGLE_ELIMINATION", "DOUBLE_ELIMINATION"] },
  { field: "koSeedingMethod", expectedValues: ["BY_RATING", "RANDOM", "MANUAL"] },
  { field: "koGrandFinalMode", expectedValues: ["SINGLE_FINAL", "BRACKET_RESET"] },
];

/**
 * Locate the `<Select ... >` block that binds to `value={values.<field>...`
 * and return the substring from the opening `<Select` through the matching
 * `</Select>` close tag.
 */
function findSelectBlock(src: string, field: string): string {
  const valueAnchor = `value={values.${field}`;
  const anchorIdx = src.indexOf(valueAnchor);
  if (anchorIdx === -1) {
    throw new Error(`Could not find value={values.${field}...} anchor in tournament-form.tsx`);
  }
  // Walk backwards from the anchor to the nearest `<Select` opening tag.
  const openIdx = src.lastIndexOf("<Select", anchorIdx);
  if (openIdx === -1) {
    throw new Error(`Could not find <Select opener before ${valueAnchor}`);
  }
  const closeIdx = src.indexOf("</Select>", anchorIdx);
  if (closeIdx === -1) {
    throw new Error(`Could not find </Select> closer after ${valueAnchor}`);
  }
  return src.slice(openIdx, closeIdx + "</Select>".length);
}

/**
 * Extract the opening tag of `<Select ... >` — i.e. everything from `<Select`
 * up to the matching `>` that closes the JSX opening tag, accounting for
 * brace-balanced JS expressions in props.
 */
function extractOpeningTag(block: string): string {
  let depth = 0;
  for (let i = 0; i < block.length; i++) {
    const ch = block[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) {
      return block.slice(0, i + 1);
    }
  }
  throw new Error(`Could not find end of <Select opening tag in block: ${block.slice(0, 80)}...`);
}

/**
 * Extract the JS expression inside `items={...}` from the opening tag,
 * returning the inner text between the outermost braces. Returns null if no
 * `items={` prop is present.
 */
function extractItemsExpr(openingTag: string): string | null {
  const marker = "items={";
  const start = openingTag.indexOf(marker);
  if (start === -1) return null;
  let depth = 1;
  let i = start + marker.length;
  for (; i < openingTag.length; i++) {
    const ch = openingTag[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return openingTag.slice(start + marker.length, i);
      }
    }
  }
  return null;
}

describe("tournament-form.tsx KO Select items prop", () => {
  for (const { field, expectedValues } of KO_SELECTS) {
    describe(`${field} Select`, () => {
      const block = findSelectBlock(source, field);
      const openingTag = extractOpeningTag(block);
      const itemsExpr = extractItemsExpr(openingTag);

      it("passes an `items={...}` prop so <SelectValue /> can render a localized trigger label", () => {
        expect(
          itemsExpr,
          `<Select> bound to "${field}" is missing the items={...} prop. Without it, Base UI's <SelectValue /> falls back to the raw enum string ("${expectedValues[0]}") instead of the translated label. Match the pattern used by the type/category/etc. Selects elsewhere in this file.`,
        ).not.toBeNull();
      });

      for (const value of expectedValues) {
        it(`items map covers SelectItem value="${value}"`, () => {
          expect(
            itemsExpr,
            `items={...} prop missing on the ${field} Select`,
          ).not.toBeNull();
          // The key may appear bare (SINGLE_ELIMINATION:) or quoted ("SINGLE_ELIMINATION":).
          const keyRe = new RegExp(`(?:["']${value}["']|\\b${value})\\s*:`);
          expect(
            keyRe.test(itemsExpr!),
            `items map for ${field} is missing key "${value}". Every <SelectItem value="..."> child must appear as a key in the items map, otherwise selecting that option leaves the trigger showing the raw enum string. items={${itemsExpr}}`,
          ).toBe(true);
        });
      }

      it("items map covers exactly the SelectItem values in the block (no orphans, no stale keys)", () => {
        expect(itemsExpr).not.toBeNull();
        const selectItemValues = Array.from(
          block.matchAll(/<SelectItem\s+value=["']([^"']+)["']/g),
          (m) => m[1],
        );
        expect(
          selectItemValues.sort(),
          `Test fixture mismatch: hardcoded expected values do not match what the source actually renders.`,
        ).toEqual([...expectedValues].sort());
      });
    });
  }
});
