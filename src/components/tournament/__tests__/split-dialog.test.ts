import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * SplitDialog (split-dialog.tsx) — splits a tournament by group or category
 * into separate tournaments. Zero prior coverage. Pins the render guard
 * (H1 edge: neither groups nor categories configured -> no dangling button),
 * the default splitBy selection (must default to an option that's actually
 * available), and the dynamically-built `items=` map for the Select — a
 * pattern distinct from tournament-form.tsx's static KO Select items (covered
 * by knockout-select-items.test.ts): here the map is built via conditional
 * object-spread (`...(hasGroups && { group: ... })`), so a permutation bug
 * (e.g. always including "category" regardless of hasCategories) would only
 * show up by checking both true/false states, not just presence.
 *
 * No jsdom/@testing-library/react configured — source-text scan (see
 * convert-type-button.test.ts header for why).
 */

const SRC = readFileSync(join(__dirname, "..", "split-dialog.tsx"), "utf-8");

describe("SplitDialog — render guard (H1: neither split axis configured)", () => {
  it("returns null when there are neither categories nor groups to split by", () => {
    expect(SRC).toMatch(/if \(!hasCategories && !hasGroups\) return null;/);
  });
});

describe("SplitDialog — default splitBy always resolves to an offered option", () => {
  it("defaults to \"group\" when groups exist, else \"category\" — never a state a hasCategories=false/hasGroups=false caller would hit before the null guard", () => {
    expect(SRC).toMatch(
      /const \[splitBy, setSplitBy\] = useState<string>\(hasGroups \? "group" : "category"\);/,
    );
  });
});

describe("SplitDialog — items= map mirrors the conditionally-rendered SelectItems", () => {
  it("builds items via the same hasGroups/hasCategories guards as the SelectItem children (both branches present)", () => {
    const selectIdx = SRC.indexOf("<Select value={splitBy}");
    expect(selectIdx).toBeGreaterThan(-1);
    const itemsMatch = SRC.slice(selectIdx, selectIdx + 400).match(
      /items=\{\{ \.\.\.\(hasGroups && \{ group: tt\("playerGroup"\) \}\), \.\.\.\(hasCategories && \{ category: tt\("categoryConfig"\) \}\) \}\}/,
    );
    expect(
      itemsMatch,
      "items= map must spread hasGroups->group and hasCategories->category independently, matching the two conditional <SelectItem> children below it",
    ).not.toBeNull();
  });

  it("renders the group SelectItem only when hasGroups, and category SelectItem only when hasCategories", () => {
    expect(SRC).toMatch(
      /\{hasGroups && <SelectItem value="group">\{tt\("playerGroup"\)\}<\/SelectItem>\}/,
    );
    expect(SRC).toMatch(
      /\{hasCategories && <SelectItem value="category">\{tt\("categoryConfig"\)\}<\/SelectItem>\}/,
    );
  });
});

describe("SplitDialog — handleSplit request lifecycle", () => {
  const fnStart = SRC.indexOf("async function handleSplit()");
  const body = SRC.slice(fnStart, SRC.indexOf("\n  }", fnStart) + 4);

  it("posts the selected splitBy value", () => {
    // apiFetch serialises the JSON body (docs/plans/client-api-fetch-sweep-guide.md).
    expect(body).toMatch(/apiFetch\(`\/api\/tournaments\/\$\{tournamentId\}\/split`, \{\s*method: "POST",\s*body: \{ splitBy \},/);
  });

  it("navigates to the tournaments list only on success (destructive/irreversible action)", () => {
    expect(body).toMatch(
      /if \(res\.ok\) \{\s*router\.push\("\/tournaments"\);\s*router\.refresh\(\);\s*\} else \{/,
    );
  });

  it("surfaces the server's error message with a translated fallback on failure", () => {
    expect(body).toMatch(/setError\(res\.error \|\| tc\("actionFailed"\)\);/);
  });

  it("always clears the loading flag in a finally block regardless of outcome", () => {
    expect(body).toMatch(/\} finally \{\s*setLoading\(false\);\s*\}/);
  });

  it("disables the confirm action while loading and swaps its label to the in-progress copy", () => {
    expect(SRC).toMatch(
      /<AlertDialogAction onClick=\{handleSplit\} disabled=\{loading\}>\s*\{loading \? tt\("splitting"\) : tt\("split"\)\}/,
    );
  });
});
