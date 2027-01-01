import { encounterConfigOf, winsNeeded, type EncounterConfig } from "../config";
import { rejudgeEncounter } from "../change-sections";
import { encounterScoreLabel, formatHalfPoints } from "../display";
import { encounterState, enterEncounterGame } from "../games";
import { encounterPoints } from "../points";
import { expandEncounter } from "../single-games";
import { mirrorEncounterResults } from "@/lib/pairing/color-swap";

vi.mock("@/lib/db", () => ({ db: {} }));

const sections = [
  { format: "RAPID" as const, timeControl: "15+10", games: 1, weight: 2 },
  { format: "BLITZ" as const, timeControl: "3+2", games: 2, weight: 1 },
];
const config = (mode: "FIXED_GAMES" | "BEST_OF", own: unknown = JSON.stringify(sections)) =>
  encounterConfigOf({ encounterGames: 3, encounterMode: mode, encounterSections: own }) as EncounterConfig;

function play(c: EncounterConfig, results: string[]) {
  let stored: unknown = null;
  results.forEach((r, i) => {
    const e = enterEncounterGame(stored, i + 1, r as never, c);
    if (!e.ok) throw new Error(e.error.code);
    stored = e.results;
  });
  return stored;
}

describe("a Swiss encounter of rapid ×2 and two blitz games", () => {
  it("1, 0, ½ reads 2½ : 1½ from the row alone", () => {
    const stored = play(config("FIXED_GAMES"), ["WHITE_WIN", "BLACK_WIN", "DRAW"]);
    expect(encounterScoreLabel({ encounterResults: stored })).toBe("2½ : 1½");
    const row = { blackPlayerId: "b", result: encounterState(stored, config("FIXED_GAMES")).result, encounterResults: stored };
    expect(row.result).toBe("WHITE_WIN");
    expect([encounterPoints(row, true, config("FIXED_GAMES")), encounterPoints(row, false, config("FIXED_GAMES"))]).toEqual([2.5, 1.5]);
  });
  it("a best of is over at 2½ : ½, and 2 : 2 is a draw", () => {
    expect(encounterState(play(config("BEST_OF"), ["WHITE_WIN", "DRAW"]), config("BEST_OF"))).toMatchObject({ finished: true, notNeeded: [false, false, true], result: "WHITE_WIN" });
    expect(encounterState(play(config("BEST_OF"), ["WHITE_WIN", "BLACK_WIN", "BLACK_WIN"]), config("BEST_OF"))).toMatchObject({ finished: true, result: "DRAW", score: { white: 2, black: 2 } });
  });
  it("every single game knows its format and has its normal result; a colour swap keeps both", () => {
    const stored = play(config("FIXED_GAMES"), ["WHITE_WIN", "BLACK_WIN", "DRAW"]);
    const games = expandEncounter({ whitePlayerId: "a", blackPlayerId: "b", result: "WHITE_WIN", encounterResults: stored });
    expect(games.map((g) => [g.whitePlayerId, g.result, (g as { gameFormat?: string }).gameFormat])).toEqual([["a", "WHITE_WIN", "RAPID"], ["b", "WHITE_WIN", "BLITZ"], ["a", "DRAW", "BLITZ"]]);
    expect(encounterScoreLabel({ encounterResults: mirrorEncounterResults(stored) })).toBe("1½ : 2½");
  });
  it("without sections everything is stored as before", () => {
    const c = config("FIXED_GAMES", null);
    expect(c.sections).toBeUndefined();
    expect(play(c, ["WHITE_WIN", "DRAW"])).toEqual(["WHITE_WIN", "DRAW", "NOT_PLAYED"]);
    expect([winsNeeded(c), winsNeeded(config("FIXED_GAMES"))]).toEqual([2, 3]);
  });
  it("other weights judge the outcome again, but never reopen a finished encounter", () => {
    const plain = config("BEST_OF", null);
    expect(rejudgeEncounter(["WHITE_WIN", "BLACK_WIN", "BLACK_WIN"], plain, config("BEST_OF"))).toMatchObject({ result: "DRAW" });
    expect(rejudgeEncounter(["BLACK_WIN", "BLACK_WIN", "NOT_PLAYED"], plain, { ...config("BEST_OF"), sections: [{ ...sections[1], games: 2 }, { ...sections[0], weight: 3 }] })).toBeNull();
  });
  it("a decimal weight shows as a decimal number", () => {
    expect([2.5, 0.5, 2.25, 0.1 + 0.2].map(formatHalfPoints)).toEqual(["2½", "½", "2.25", "0.3"]);
  });
});
