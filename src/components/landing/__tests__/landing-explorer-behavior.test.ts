import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// LandingExplorer is stateful (useRouter/useSearchParams/useState/useEffect);
// zero prior coverage (its lower-level helpers in @/lib/landing/explorer-state
// were already covered in Batch 26 — this pins the COMPONENT's own wiring).
const source = readFileSync(resolve(__dirname, "..", "landing-explorer.tsx"), "utf8");

describe("LandingExplorer — default-state short circuit", () => {
  it("skips the fetch entirely and reuses the server-rendered initial data when filter+page are both default", () => {
    const effectStart = source.indexOf("useEffect(() => {");
    const guardBlock = source.slice(effectStart, effectStart + 200);
    expect(guardBlock).toMatch(/if \(isDefaultState\(filter, page\)\) return;/);
    // The reset to `initial` happens while rendering when the query changes
    // (React's "adjust state on prop change" pattern), not inside the effect.
    expect(source).toMatch(
      /if \(queryKey !== prevQueryKey\) \{\s*setPrevQueryKey\(queryKey\);\s*if \(isDefault\) \{\s*setData\(initial\);\s*setLoading\(false\);\s*\} else \{\s*setLoading\(true\);\s*\}\s*\}/,
    );
  });

  it("re-fetches keyed off the FULL search-params string (so sort/page/filter changes all trigger a refetch)", () => {
    expect(source).toMatch(/\}, \[searchParams\.toString\(\)\]\);/);
  });

  it("marks the fetch cancelled on cleanup so a stale slow response can't clobber a newer one", () => {
    const effectStart = source.indexOf("useEffect(() => {");
    const effectBody = source.slice(effectStart, source.indexOf("}, [searchParams.toString()])", effectStart));
    expect(effectBody).toMatch(/let cancelled = false;/);
    expect(effectBody).toMatch(/if \(!cancelled && d\) setData\(d\);/);
    expect(effectBody).toMatch(/return \(\) => \{\s*cancelled = true;\s*\};/);
  });
});

describe("LandingExplorer — navigation", () => {
  it("changing the filter always resets to page 1", () => {
    expect(source).toMatch(/onChange=\{\(next\) => navigate\(next, 1\)\}/);
  });

  it("navigate() serializes filter+page+the CURRENT view (doesn't reset view on filter change)", () => {
    const navigateStart = source.indexOf("const navigate = ");
    const navigateBody = source.slice(navigateStart, source.indexOf("};", navigateStart) + 2);
    expect(navigateBody).toMatch(/serializeQuery\(nextFilter, nextPage, view\)/);
  });

  it("setView() preserves the current filter+page, only the view mode changes", () => {
    const setViewStart = source.indexOf("const setView = ");
    const setViewBody = source.slice(setViewStart, source.indexOf("};", setViewStart) + 2);
    expect(setViewBody).toMatch(/serializeQuery\(filter, page, v\)/);
  });

  it("navigation uses router.replace with scroll:false (doesn't jump the page or add a history entry per filter tweak)", () => {
    const replaceCalls = source.match(/router\.replace\(`\/\$\{qs\}`, \{ scroll: false \}\)/g) ?? [];
    expect(replaceCalls.length).toBe(2); // navigate() and setView()
  });
});

describe("LandingExplorer — view-mode branching", () => {
  it("renders LandingMap only in 'map' view; LandingGrid otherwise", () => {
    expect(source).toMatch(/\{view === "map" \? \(\s*<LandingMap filter=\{filter\} \/>\s*\) : \(/);
  });

  it("LandingGrid receives the explorer's own loading flag (map view has its own internal loading state instead)", () => {
    expect(source).toMatch(/<LandingGrid[\s\S]*?loading=\{loading\}/);
  });
});
