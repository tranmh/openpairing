import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// PlayerLookup is stateful (useState/useCallback/useEffect); zero prior
// coverage. Source-scan style — see club-directory-behavior.test.ts sibling.
const source = readFileSync(resolve(__dirname, "..", "player-lookup.tsx"), "utf8");

describe("PlayerLookup", () => {
  it("requires at least 2 characters in EITHER the name or club field before searching", () => {
    const loadStart = source.indexOf("const load = useCallback");
    const loadBody = source.slice(loadStart, loadStart + 300);
    expect(loadBody).toMatch(/if \(q\.trim\(\)\.length < 2 && club\.trim\(\)\.length < 2\) \{/);
    expect(loadBody).toMatch(/setEntries\(\[\]\);\s*return;/);
  });

  it("debounces the search by 250ms", () => {
    expect(source).toMatch(/setTimeout\(load,\s*250\)/);
  });

  it("the export button's disabled gate mirrors load()'s own 2-char minimum exactly", () => {
    expect(source).toMatch(
      /const canExport = q\.trim\(\)\.length >= 2 \|\| club\.trim\(\)\.length >= 2;/,
    );
    expect(source).toMatch(/disabled=\{!canExport\}/);
  });

  it("the status line has three distinct states: searching / result count / hint — never blank", () => {
    const pStart = source.indexOf('<p aria-live="polite">');
    const pBlock = source.slice(pStart, source.indexOf("</p>", pStart));
    expect(pBlock).toMatch(/loading\s*\?\s*t\("searching"\)/);
    expect(pBlock).toMatch(/touched\s*\?\s*t\("resultCount", \{ count: entries\.length \}\)/);
    expect(pBlock).toMatch(/:\s*t\("hint"\)/);
  });

  it("the name input autofocuses (search is the primary action on this page)", () => {
    expect(source).toMatch(/<input[\s\S]{0,200}autoFocus/);
  });

  it("player names link to their public profile only when publicProfileHref resolves", () => {
    expect(source).toMatch(/href \? <Link href=\{href\}>\{p\.name\}<\/Link> : p\.name/);
  });

  it("the table has 7 columns: name/title/club/dwz/elo/rapid/blitz", () => {
    const theadStart = source.indexOf("<thead>");
    const theadBlock = source.slice(theadStart, source.indexOf("</thead>", theadStart));
    const thCount = (theadBlock.match(/<th /g) ?? []).length;
    expect(thCount).toBe(7);
  });
});
