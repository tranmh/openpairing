import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// ClubDirectory is stateful (useState/useCallback/useEffect) so it can't be
// direct-call rendered (no jsdom in this repo). Zero prior coverage.
// Source-scan style, mirroring mobile-nav-auth-branch.test.ts.
const source = readFileSync(resolve(__dirname, "..", "club-directory.tsx"), "utf8");

describe("ClubDirectory", () => {
  it("debounces the search by 200ms (setTimeout, cleared on re-run)", () => {
    expect(source).toMatch(/setTimeout\(\(\) => load\([^)]*\), 200\)|setTimeout\(\(\) => load\(\(\) => current\), 200\)/);
    expect(source).toMatch(/clearTimeout\(id\)/);
  });

  it("every text-filter change resets the page back to 1 via onFilterChange", () => {
    expect(source).toMatch(/function onFilterChange\(setter: \(v: string\) => void\) \{/);
    const fnStart = source.indexOf("function onFilterChange");
    const fnBody = source.slice(fnStart, fnStart + 200);
    expect(fnBody).toMatch(/setPage\(1\)/);
  });

  it("changing the sort dropdown also resets to page 1", () => {
    const selectStart = source.indexOf("<select");
    const selectBlock = source.slice(selectStart, source.indexOf("</select>", selectStart));
    expect(selectBlock).toMatch(/setPage\(1\)/);
    expect(selectBlock).toMatch(/setSort\(/);
  });

  it("the export link mirrors filters+sort but explicitly omits page/pageSize (unpaginated export)", () => {
    const exportBlockStart = source.indexOf("// Export mirrors");
    const exportBlockEnd = source.indexOf("exportHref", exportBlockStart);
    const block = source.slice(exportBlockStart, exportBlockEnd + 40);
    expect(block).not.toMatch(/exportParams\.set\(["']page["']/);
    expect(block).toMatch(/exportParams\.set\(["']sort["'],\s*sort\)/);
  });

  it("the empty-results row is only shown once loading has finished", () => {
    expect(source).toMatch(/\{!loading && \(data\?\.clubs\.length \?\? 0\) === 0 && \(/);
  });

  it("pagination buttons are gated on page<=1 (prev) and hasMore (next)", () => {
    expect(source).toMatch(/disabled=\{page <= 1\}/);
    expect(source).toMatch(/disabled=\{!data\?\.hasMore\}/);
  });

  it("the club map is fed the SAME three filters as the table (kept in lock-step)", () => {
    expect(source).toMatch(/<ClubMap q=\{q\} postalCode=\{postalCode\} city=\{city\} \/>/);
  });

  it("the result count is announced via aria-live for screen readers", () => {
    expect(source).toMatch(/<p aria-live="polite">/);
  });

  it("each club name links to its public club page by slug, each group to its own page", () => {
    expect(source).toContain("`/public/clubs/${c.slug}` : `/public/clubs/groups/${c.id}`");
  });
});
