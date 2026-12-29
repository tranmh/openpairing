import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// LandingFilterBar is stateful (useState/useRef/useEffect); zero prior
// coverage (its lower-level helpers reconcileSearchInput/explorer-state were
// already covered in Batch 26 — this pins the COMPONENT's own wiring:
// the dirty-flag, chip toggling, and the debounce/reconcile effects).
const source = readFileSync(resolve(__dirname, "..", "landing-filter-bar.tsx"), "utf8");

describe("LandingFilterBar — dirty state", () => {
  it("is dirty if ANY of query/types/statuses/sort differs from the all-clear defaults", () => {
    expect(source).toMatch(
      /const dirty =\s*value\.q !== "" \|\|\s*value\.types\.length > 0 \|\|\s*value\.statuses\.length > 0 \|\|\s*value\.sort !== "date_desc";/,
    );
  });

  it("the reset button clears every filter field at once, not one at a time", () => {
    expect(source).toMatch(
      /onChange\(\{ q: "", types: \[\], statuses: \[\], sort: "date_desc" \}\)/,
    );
  });

  it("the reset button only renders while dirty", () => {
    expect(source).toMatch(/\{dirty && \(\s*<button/);
  });
});

describe("LandingFilterBar — chip toggling", () => {
  it("toggleArr adds a value if absent and removes it if present (a true toggle, not append-only)", () => {
    const start = source.indexOf("const toggleArr =");
    const body = source.slice(start, source.indexOf(";", start + 20) + 1);
    expect(body).toMatch(/arr\.includes\(v\) \? arr\.filter\(\(x\) => x !== v\) : \[\.\.\.arr, v\]/);
  });

  it("facet counts are only shown when the count is a positive number (never a bare 0 badge)", () => {
    const countBadges = source.match(/typeof count === "number" && count > 0 && <span/g) ?? [];
    expect(countBadges.length).toBe(2); // one for type chips, one for status chips
  });
});

describe("LandingFilterBar — debounced search input", () => {
  it("debounces onChange by 300ms after the last keystroke", () => {
    expect(source).toMatch(/setTimeout\(\(\) => \{\s*lastPushedRef\.current = qLocal;\s*onChange\(\{ \.\.\.value, q: qLocal \}\);\s*\}, 300\);/);
  });

  it("skips scheduling a debounce timer at all when the local value already matches what was last pushed", () => {
    const effectStart = source.lastIndexOf("useEffect(() => {\n    if (qLocal === lastPushedRef.current) return;");
    expect(effectStart).toBeGreaterThan(-1);
  });

  it("reconciles local input state against parent/lastPushed via the shared reconcileSearchInput helper (not a local reimplementation)", () => {
    expect(source).toMatch(/from\s+["']@\/lib\/landing\/search-sync["']/);
    expect(source).toMatch(/reconcileSearchInput\(\{\s*local: qLocal,\s*parent: value\.q,\s*lastPushed: lastPushedRef\.current,\s*\}\)/);
  });
});

describe("LandingFilterBar — status label localization", () => {
  it("maps each TournamentStatus to its own dedicated tournament.* translation key (not a generic fallback)", () => {
    expect(source).toMatch(/status === "SETUP"\s*\?\s*tStatus\("statusSetup"\)/);
    expect(source).toMatch(/status === "IN_PROGRESS"\s*\?\s*tStatus\("statusInProgress"\)/);
    expect(source).toMatch(/:\s*tStatus\("statusCompleted"\)/);
  });
});
