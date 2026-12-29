import { describe, expect, it } from "vitest";
import { clubFixtures, dayKey, fixtureNotices, sortFixtures, teamFixtures, type Fixture } from "../fixtures";
import { NO_MATCH_FACTS } from "../match-facts";

const team = (id: string, club: string | null) => ({ id, name: id.toUpperCase(), leagueClubId: club });

function fx(id: string, home: string, away: string | null, at: string | null, over: Partial<Fixture["facts"]> = {}, round = 1): Fixture {
  return {
    teamPairingId: id,
    tournamentId: "t1",
    tournamentName: "Division",
    roundNumber: round,
    home: team(home, `club-${home[0]}`),
    away: away ? team(away, `club-${away[0]}`) : null,
    homeScore: 0,
    awayScore: 0,
    decided: false,
    facts: { ...NO_MATCH_FACTS, at: at ? new Date(at) : null, ...over },
  };
}

describe("fixture lists", () => {
  const list = [
    fx("m3", "a1", "b1", null, {}, 3),
    fx("m2", "b1", "a2", "2026-10-11T12:00:00Z", {}, 2),
    fx("m1", "a1", "c1", "2026-10-04T12:00:00Z", {}, 1),
    fx("m4", "a2", null, "2026-10-04T12:00:00Z", {}, 1),
  ];

  it("sorts by date, matches without a date last", () => {
    expect(sortFixtures(list).map((f) => f.teamPairingId)).toEqual(["m1", "m4", "m2", "m3"]);
  });

  it("lists a team's matches and byes", () => {
    expect(teamFixtures(list, "a2").map((f) => f.teamPairingId)).toEqual(["m4", "m2"]);
  });

  it("lists a club's matches, home only on request (a bye is no home match)", () => {
    expect(clubFixtures(list, "club-a").map((f) => f.teamPairingId)).toEqual(["m1", "m4", "m2", "m3"]);
    expect(clubFixtures(list, "club-a", { homeOnly: true }).map((f) => f.teamPairingId)).toEqual(["m1", "m3"]);
  });
});

describe("fixtureNotices", () => {
  const venue = { number: 1, name: "Clubhouse", address: null };

  it("notes two home matches of one club at the same venue and time", () => {
    const at = "2026-10-04T12:00:00Z";
    const notices = fixtureNotices([
      fx("m1", "a1", "b1", at, { venue, venueId: "v1", hostClubId: "club-a" }),
      fx("m2", "a2", "c1", at, { venue, venueId: "v1", hostClubId: "club-a" }),
      fx("m3", "a3", "c2", "2026-10-04T15:00:00Z", { venue, venueId: "v1", hostClubId: "club-a" }),
    ]);
    expect(notices).toEqual([
      { code: "VENUE_CLASH", clubId: "club-a", venueName: "Clubhouse", at: "2026-10-04T12:00:00.000Z", teamPairingIds: ["m1", "m2"] },
    ]);
  });

  it("a central round is no clash", () => {
    const at = "2026-10-04T12:00:00Z";
    expect(
      fixtureNotices([
        fx("m1", "a1", "b1", at, { venue, venueId: "v1", hostClubId: "club-a", central: true }),
        fx("m2", "a2", "c1", at, { venue, venueId: "v1", hostClubId: "club-a", central: true }),
      ]),
    ).toEqual([]);
  });

  it("notes a team playing twice on one (Berlin) day, never a bye or a match without a date", () => {
    const notices = fixtureNotices([
      fx("m1", "a1", "b1", "2026-10-04T08:00:00Z"),
      fx("m2", "c1", "a1", "2026-10-04T20:00:00Z", {}, 2),
      fx("m3", "a1", null, "2026-10-04T10:00:00Z", {}, 3),
      fx("m4", "a1", "d1", null, {}, 4),
    ]);
    expect(notices).toEqual([{ code: "TEAM_TWICE_ON_DAY", teamId: "a1", day: "2026-10-04", teamPairingIds: ["m1", "m2"] }]);
  });

  it("days are calendar days of the league's time zone", () => {
    expect(dayKey(new Date("2026-10-04T22:30:00Z"))).toBe("2026-10-05");
    expect(dayKey(new Date("2026-10-04T22:30:00Z"), "UTC")).toBe("2026-10-04");
  });
});
