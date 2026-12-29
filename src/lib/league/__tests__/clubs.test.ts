import { describe, expect, it } from "vitest";
import { clubTeamDisplayName, clubTeamNumberConflict, nextClubTeamNumber, romanNumeral } from "../clubs";

describe("club teams", () => {
  it("writes team numbers as Roman numerals", () => {
    expect([1, 2, 3, 4, 5, 9, 14, 39].map(romanNumeral)).toEqual(["I", "II", "III", "IV", "V", "IX", "XIV", "XXXIX"]);
    expect(romanNumeral(0)).toBe("0");
    expect(romanNumeral(40)).toBe("40");
  });

  it("names a club's team by the short name when there is one", () => {
    expect(clubTeamDisplayName({ name: "Schachklub Wernau", shortName: "SK Wernau" }, 2)).toBe("SK Wernau II");
    expect(clubTeamDisplayName({ name: "SV Backnang", shortName: null }, 1)).toBe("SV Backnang I");
    expect(clubTeamDisplayName({ name: "SV Backnang", shortName: "  " }, null)).toBe("SV Backnang");
  });

  const season = [
    { teamId: "t1", tournamentId: "ol", leagueClubId: "c1", clubTeamNumber: 1 },
    { teamId: "t2", tournamentId: "ll", leagueClubId: "c1", clubTeamNumber: 2 },
    { teamId: "t3", tournamentId: "ll", leagueClubId: "c2", clubTeamNumber: 1 },
    { teamId: "t4", tournamentId: "ll", leagueClubId: null, clubTeamNumber: null },
  ];

  it("a club's team number is unique in the season", () => {
    expect(clubTeamNumberConflict(season, { teamId: "new", leagueClubId: "c1", clubTeamNumber: 2 })?.teamId).toBe("t2");
    expect(clubTeamNumberConflict(season, { teamId: "t2", leagueClubId: "c1", clubTeamNumber: 2 })).toBeNull();
    expect(clubTeamNumberConflict(season, { teamId: "new", leagueClubId: "c1", clubTeamNumber: 3 })).toBeNull();
    expect(clubTeamNumberConflict(season, { teamId: "new", leagueClubId: "c2", clubTeamNumber: 2 })).toBeNull();
    expect(clubTeamNumberConflict(season, { teamId: "new", leagueClubId: null, clubTeamNumber: 1 })).toBeNull();
    expect(clubTeamNumberConflict(season, { teamId: "new", leagueClubId: "c1", clubTeamNumber: null })).toBeNull();
  });

  it("the next free number of a club", () => {
    expect(nextClubTeamNumber(season, "c1")).toBe(3);
    expect(nextClubTeamNumber(season, "c2")).toBe(2);
    expect(nextClubTeamNumber(season, "c9")).toBe(1);
  });
});
