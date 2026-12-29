import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// SavedRow is stateful (useSavedTournaments/useState/useEffect); zero prior
// coverage. Source-scan style — the pure cookie logic it wraps
// (use-saved-tournaments.ts) was already deferred/documented in Batch 26 as
// untestable without jsdom; this pins SavedRow's OWN fetch/filter wiring.
const source = readFileSync(resolve(__dirname, "..", "saved-row.tsx"), "utf8");

describe("SavedRow", () => {
  it("renders nothing at all until hydrated, or once hydrated with nothing saved (avoids an SSR/client flash)", () => {
    expect(source).toMatch(/if \(!hydrated \|\| saved\.length === 0 \|\| items\.length === 0\) return null;/);
  });

  it("resets the visible list to empty as soon as the saved-cookie state empties out (not left stale)", () => {
    const effectStart = source.indexOf("useEffect(() => {");
    const guardBlock = source.slice(effectStart, effectStart + 250);
    expect(guardBlock).toMatch(/if \(!hydrated \|\| saved\.length === 0\) \{/);
    expect(guardBlock).toMatch(/setItems\(\[\]\);\s*return;/);
  });

  it("filters the fetched page down to only the ids present in the saved set (server doesn't pre-filter)", () => {
    expect(source).toMatch(/const set = new Set\(saved\);/);
    expect(source).toMatch(/setItems\(data\.items\.filter\(\(t\) => set\.has\(t\.id\)\)\);/);
  });

  it("dims the grid (not hides it) while a refetch is in flight", () => {
    expect(source).toMatch(/opacity: loading \? 0\.6 : 1/);
  });

  it("fetches a large enough page (60) to plausibly contain every saved tournament in one request", () => {
    expect(source).toMatch(/params\.set\("pageSize", "60"\);/);
  });
});
