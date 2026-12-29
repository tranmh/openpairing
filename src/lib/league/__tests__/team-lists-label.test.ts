/**
 * How the team-list blocks name teams (league WTO port, phase 2; final review:
 * a club admin learns nothing about other clubs' lists): the director reads
 * every team by name, a club admin the own club's teams by name and other
 * clubs' teams only as a count.
 */
import { describe, expect, it } from "vitest";
import { teamsLabeller, type SquadRuleContext } from "../squad-checks";
import { WTO_SQUAD_RULES } from "../squad-rules";

const team = (club: string, n: number, name: string) => ({
  teamId: `${club}${n}`,
  name,
  leagueClubId: club,
  secondLeagueClubId: null,
  clubTeamNumber: n,
  tournamentId: "d",
  divisionName: "D",
  leagueLevel: 1,
  boardCount: 8,
  rules: WTO_SQUAD_RULES,
});
const ctx: SquadRuleContext = {
  teams: [team("A", 1, "Club A"), team("B", 2, "Club B II")],
  divisions: new Map(),
  entries: [],
  seasonEndYear: 2027,
  clubNames: new Map([
    ["A", "Club A"],
    ["B", "Club B"],
    ["C", "Club C"],
  ]),
};
const count = (n: number) => `${n} other`;
const refs = [
  { leagueClubId: "A", number: 1 },
  { leagueClubId: "B", number: 2 },
  { leagueClubId: "C", number: 3 },
];

describe("teamsLabeller", () => {
  it("the director reads every team; a team of no division by its club's name and number", () => {
    expect(teamsLabeller(ctx, null, count)(refs)).toBe("Club A, Club B II, Club C III");
  });
  it("a club admin reads the own club's teams, the others only counted", () => {
    const label = teamsLabeller(ctx, "A", count)(refs);
    expect(label).toBe("Club A, 2 other");
    expect(label).not.toMatch(/Club [BC]/);
  });
});
