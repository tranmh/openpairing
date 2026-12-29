import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import type { TeamEntrant } from "../team-entrants";
import { bracketTeamByeMatch, eligibleTeamEntrants, teamByeMatch, teamLineup } from "../team-entrants";

const member = (id: string, boardNumber: number, active = true) => ({
  boardNumber,
  player: { id, active, ratingNational: 0, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null },
});
const team = (id: string, members: ReturnType<typeof member>[], active = true) =>
  ({ id, active, members }) as unknown as TeamEntrant;

describe("team entrants", () => {
  test("lineup: player id, board, active flag", () => {
    expect(teamLineup(team("t1", [member("a", 1), member("b", 2, false)]))).toEqual([
      { playerId: "a", boardNumber: 1, active: true },
      { playerId: "b", boardNumber: 2, active: false },
    ]);
  });

  test("eligible: not withdrawn and at least one seatable player", () => {
    const teams = [
      team("ok", [member("a", 1)]),
      team("withdrawn", [member("b", 1)], false),
      team("nobody", [member("c", 1, false)]),
    ];
    expect(eligibleTeamEntrants(teams).map((t) => t.id)).toEqual(["ok"]);
  });

  test("teamByeMatch: board points on every board, a row per seatable member", () => {
    const lineup = [
      { playerId: "b", boardNumber: 2, active: true },
      { playerId: "a", boardNumber: 1, active: false },
      { playerId: "c", boardNumber: 3, active: true },
    ];
    const match = teamByeMatch("t1", lineup, { boardCount: 2, pointsForBye: 1 }, "BYE");
    expect(match).toEqual({
      homeTeamId: "t1",
      awayTeamId: null,
      homeScore: 2,
      awayScore: 0,
      boards: [
        { boardNumber: 1, whitePlayerId: "b", blackPlayerId: null, result: "BYE", whiteIsHome: true },
        { boardNumber: 2, whitePlayerId: "c", blackPlayerId: null, result: "BYE", whiteIsHome: true },
      ],
    });
    expect(Object.keys(match)).toEqual(["homeTeamId", "awayTeamId", "homeScore", "awayScore", "boards"]);
    const manual = teamByeMatch("t1", lineup, { boardCount: 2, pointsForBye: 1 }, "BYE", { isManual: false });
    expect(Object.keys(manual)).toEqual(["homeTeamId", "awayTeamId", "isManual", "homeScore", "awayScore", "boards"]);
  });

  test("bracketTeamByeMatch: match points as the home score, no boards", () => {
    expect(bracketTeamByeMatch("t1", { matchPointsForBye: 2 }, { koBracketSlot: 3, koMatchNumber: 1 })).toEqual({
      homeTeamId: "t1",
      awayTeamId: null,
      homeScore: 2,
      koBracketSlot: 3,
      koMatchNumber: 1,
      boards: [],
    });
  });
});
