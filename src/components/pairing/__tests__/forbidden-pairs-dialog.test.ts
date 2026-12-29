import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// ForbiddenPairsDialog (do-not-pair rules, e.g. siblings/clubmates who must
// never meet), scanned in the source (allowlisted in
// src/test/source-text-allowlist.json). A new test mounts the dialog through
// the component harness instead, as view-behaviour/exclusion-dialog.test.tsx
// does for ExclusionDialog.

const source = readFileSync(
  resolve(__dirname, "..", "forbidden-pairs-dialog.tsx"),
  "utf8",
);

function extractFunctionBlock(fnName: string): string {
  const marker = `function ${fnName}(`;
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`could not find function ${fnName}`);
  const braceStart = source.indexOf("{", start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unbalanced braces scanning ${fnName}`);
}

describe("ForbiddenPairsDialog", () => {
  test("handleAdd rejects a self-pair (player1Id === player2Id)", () => {
    const block = extractFunctionBlock("handleAdd");
    expect(block).toMatch(/if \(!player1Id \|\| !player2Id \|\| player1Id === player2Id\) return;/);
  });

  test("handleAdd rejects an existing pair in EITHER order (A,B) or (B,A) — undirected pair", () => {
    const block = extractFunctionBlock("handleAdd");
    expect(block).toMatch(
      /\(p\.player1\.id === player1Id && p\.player2\.id === player2Id\) \|\|\s*\n\s*\(p\.player1\.id === player2Id && p\.player2\.id === player1Id\)/,
    );
    expect(block).toMatch(/if \(exists\) return;/);
  });

  test("handleAdd clears both selects after a successful add (ready for the next pair)", () => {
    const block = extractFunctionBlock("handleAdd");
    expect(block).toMatch(/setPlayer1Id\(""\);/);
    expect(block).toMatch(/setPlayer2Id\(""\);/);
  });

  test("the add button is disabled under exactly the same conditions handleAdd bails out on (no dead click)", () => {
    // UI guard must mirror the logic guard: no player1, no player2, same
    // player twice, or a save already in flight.
    expect(source).toMatch(
      /disabled=\{!player1Id \|\| !player2Id \|\| player1Id === player2Id \|\| saving\}/,
    );
  });

  test("player B's option list excludes whichever player is currently selected as player A (no self-pair offerable)", () => {
    expect(source).toMatch(
      /sortedPlayers\.filter\(\(p\) => p\.id !== player1Id\)/,
    );
  });

  test("handleDelete removes exactly the pair at the given index, preserving the rest", () => {
    const block = extractFunctionBlock("handleDelete");
    expect(block).toMatch(/\.filter\(\(_, i\) => i !== index\)/);
  });

  test("data is (re)loaded whenever the dialog opens, not just once on mount", () => {
    expect(source).toMatch(
      /useEffect\(\(\) => \{\s*if \(!open\) return;[\s\S]*?fetchForbiddenPairs\(tournamentId\)[\s\S]*?\}, \[open, tournamentId\]\);/,
    );
  });

  test("delete buttons are disabled while a save is in flight (prevents a second delete racing the first)", () => {
    expect(source).toMatch(/onClick=\{\(\) => handleDelete\(i\)\}\s*disabled=\{saving\}/);
  });

  test("renders nothing when closed (no fixed overlay left mounted)", () => {
    expect(source).toMatch(/if \(!open\) return null;/);
  });

  test("players in both selects are sorted by starting rank, not raw array/API order", () => {
    expect(source).toMatch(
      /const sortedPlayers = \[\.\.\.players\]\.sort\(\s*\(a, b\) => a\.startingRank - b\.startingRank\s*\);/,
    );
  });
});
