import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// LandingMap is stateful (useState/useEffect); zero prior coverage beyond
// its sibling map-ssr-guard.test.ts (which only checks the dynamic-import
// SSR wrapper, not this component's own fetch/state logic).
const source = readFileSync(resolve(__dirname, "..", "landing-map.tsx"), "utf8");

describe("LandingMap — three-state render (loading / error-or-empty / data)", () => {
  it("loading always wins first, even if stale data or an error flag is also set", () => {
    const ifs = [...source.matchAll(/if \([^)]*\) return/g)].map((m) => m[0]);
    expect(ifs[0]).toMatch(/if \(loading\) return/);
  });

  it("treats a fetch error the SAME as 'no coordinate data' (one shared empty message, not two)", () => {
    expect(source).toMatch(/if \(error \|\| !data \|\| data\.points\.length === 0\) \{/);
    expect(source).toMatch(/\{t\("mapWithoutCoords"\)\}/);
  });
});

describe("LandingMap — re-fetch keying", () => {
  it("the filterKey normalizes types/statuses by sorting them (order-insensitive refetch key)", () => {
    expect(source).toMatch(
      /const filterKey = JSON\.stringify\(\[\s*filter\.q,\s*\[\.\.\.filter\.types\]\.sort\(\),\s*\[\.\.\.filter\.statuses\]\.sort\(\),\s*\]\);/,
    );
  });

  it("resets both loading and error state at the start of every re-fetch", () => {
    // Reset happens while rendering when filterKey changes (React's "adjust
    // state on prop change" pattern), so the effect itself only fetches.
    expect(source).toMatch(
      /if \(filterKey !== prevFilterKey\) \{\s*setPrevFilterKey\(filterKey\);\s*setLoading\(true\);\s*setError\(false\);\s*\}/,
    );
  });

  it("guards every state update against a stale response after the effect has been cleaned up", () => {
    const effectStart = source.indexOf("useEffect(() => {");
    const effectBody = source.slice(effectStart, source.indexOf("}, [filterKey])", effectStart));
    expect(effectBody).toMatch(/if \(!cancelled\) setData\(d\);/);
    expect(effectBody).toMatch(/if \(!cancelled\) setError\(true\);/);
    expect(effectBody).toMatch(/if \(!cancelled\) setLoading\(false\);/);
  });
});

describe("LandingMap — server-side cap note", () => {
  it("only shows the 'results capped' note when the server actually capped the response", () => {
    expect(source).toMatch(/\{data\.capped && \(/);
    expect(source).toMatch(/t\("mapCapped", \{ returned: data\.returned, matched: data\.matched \}\)/);
  });
});
