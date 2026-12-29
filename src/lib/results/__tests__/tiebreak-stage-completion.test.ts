import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Result entry on a KO tiebreak round (e.g. Rapid = 2 games per match) must use
// the stage-specific games-per-match count, not tournament.koGamesPerMatch.
// Without this, all 4 results in a 2-game Rapid tiebreak still leave the
// round at IN_PROGRESS because the system thinks 3 more games are coming
// (assumes the tournament's overall koGamesPerMatch=5).
//
// The rule lives in individualRoundStatusAfterEntry (round-status.ts, called by
// the rounds PATCH individual path). The behaviour is pinned by round-status.test.ts
// ("a RAPID tiebreak round uses two games regardless of koGamesPerMatch") and
// individual-results-characterization.test.ts; these source-text checks are
// the original regression guard, kept next to the code they read.
describe("individualRoundStatusAfterEntry uses stage-specific gamesPerMatch on tiebreak rounds", () => {
  const file = resolve(__dirname, "../round-status.ts");

  test("imports gamesForStage from @/lib/knockout", () => {
    const source = readFileSync(file, "utf8");
    expect(source).toMatch(/import\s+\{[^}]*gamesForStage[^}]*\}\s+from\s+"@\/lib\/knockout"/);
  });

  test("branches on round.koTiebreakStage when computing gamesPerMatchForRound", () => {
    const source = readFileSync(file, "utf8");
    expect(source).toContain("round.koTiebreakStage");
    expect(source).toContain("gamesForStage(round.koTiebreakStage)");
  });

  test("falls back to tournament.koGamesPerMatch when no tiebreak stage", () => {
    const source = readFileSync(file, "utf8");
    // The fallback expression must include the tournament setting.
    expect(source).toMatch(/tournament\.koGamesPerMatch\s*\?\?\s*1/);
  });

  test("summarizeKoRoundStatus call uses the computed gamesPerMatchForRound", () => {
    const source = readFileSync(file, "utf8");
    expect(source).toMatch(
      /summarizeKoRoundStatus\([\s\S]*?gamesPerMatchForRound/,
    );
  });
});
