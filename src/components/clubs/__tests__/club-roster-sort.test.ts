import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// ClubRoster is stateful (useState/useMemo) so it can't be direct-call
// rendered — its sort comparator/toggle logic is inline, not an exported
// pure function, so this pins the source shape (source-scan, same
// technique used throughout this batch/Batch 31 for stateful components).
const source = readFileSync(resolve(__dirname, "..", "club-roster.tsx"), "utf8");

describe("ClubRoster — sort behavior", () => {
  it("defaults to sorting by DWZ, descending", () => {
    expect(source).toMatch(/useState<SortKey>\("DWZ"\)/);
    expect(source).toMatch(/useState<"asc" \| "desc">\("desc"\)/);
  });

  it("name sorting uses German locale-aware comparison (localeCompare with 'de')", () => {
    expect(source).toMatch(/a\.name\.localeCompare\(b\.name, "de"\)/);
  });

  it("rating-column sorting treats a missing rating as lower than any real rating (-1 sentinel)", () => {
    expect(source).toMatch(/\(a\.ratings\[sortKey\] \?\? -1\) - \(b\.ratings\[sortKey\] \?\? -1\)/);
  });

  it("clicking the currently-active column toggles direction instead of resetting it", () => {
    const toggleStart = source.indexOf("function toggle(key: SortKey)");
    const toggleBody = source.slice(toggleStart, source.indexOf("\n  }", toggleStart));
    expect(toggleBody).toMatch(/if \(key === sortKey\)/);
    expect(toggleBody).toMatch(/setDir\(\(d\) => \(d === "asc" \? "desc" : "asc"\)\)/);
  });

  it("clicking a DIFFERENT column resets direction: ascending for name, descending for rating columns", () => {
    const toggleStart = source.indexOf("function toggle(key: SortKey)");
    const toggleBody = source.slice(toggleStart, source.indexOf("\n  }", toggleStart));
    expect(toggleBody).toMatch(/setDir\(key === "name" \? "asc" : "desc"\)/);
  });

  it("aria-sort reflects the active column/direction and 'none' for every other column", () => {
    expect(source).toMatch(
      /sortKey === key \? \(dir === "asc" \? "ascending" : "descending"\) : "none"/,
    );
  });

  it("renders the localized empty-roster message instead of an empty table when roster.length===0", () => {
    expect(source).toMatch(/if \(roster\.length === 0\) \{\s*return <p>\{t\("rosterEmpty"\)\}<\/p>;/);
  });

  it("player names link to their public profile only when publicProfileHref resolves (else bare text)", () => {
    expect(source).toMatch(/href \? <Link href=\{href\}>\{p\.name\}<\/Link> : p\.name/);
  });

  it("DWZ column uses formatDwzWithIndex (rating+index), while FIDE columns fall back to a bare em dash", () => {
    expect(source).toMatch(/formatDwzWithIndex\(p\.ratings\.DWZ, p\.dwzIndex\)/);
    expect(source).toMatch(/p\.ratings\.FIDE_STANDARD \?\? "—"/);
  });
});
