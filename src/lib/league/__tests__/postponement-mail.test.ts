import { describe, expect, it } from "vitest";
import { nextSeasonRecipients, teamClubContacts } from "../league-mail";
import { postponementMailRecipients } from "../postponement-mail";

/** Who hears of a postponement (league WTO port, phase 7; a product decision, not a WTO rule). */
const r = (email: string) => ({ email, name: email });
const base = {
  homeOfficials: [r("home-captain@x"), r("home-mail@x")],
  awayOfficials: [r("away-captain@x")],
  directors: [r("director@x")],
  clubContacts: [r("home-club@x"), r("away-club@x")],
  requester: r("home-captain@x"),
};
const emails = (list: { email: string }[]) => list.map((x) => x.email);

describe("postponementMailRecipients", () => {
  it("a request: the other team's officials and the directors", () => {
    expect(emails(postponementMailRecipients("requested", { ...base, requestingSide: "HOME" }))).toEqual(["away-captain@x", "director@x"]);
    expect(emails(postponementMailRecipients("requested", { ...base, requestingSide: "AWAY", requester: r("away-captain@x") }))).toEqual([
      "home-captain@x",
      "home-mail@x",
      "director@x",
    ]);
  });

  it("a director's request names no side: both teams' officials and the directors", () => {
    expect(emails(postponementMailRecipients("requested", { ...base, requestingSide: null, requester: r("director@x") }))).toEqual([
      "home-captain@x",
      "home-mail@x",
      "away-captain@x",
      "director@x",
    ]);
  });

  it("a consent or a decline: who asked and the directors", () => {
    for (const event of ["consented", "declined"] as const) {
      expect(emails(postponementMailRecipients(event, { ...base, requestingSide: "HOME" }))).toEqual(["home-captain@x", "director@x"]);
    }
  });

  it("the director's decision or a direct postpone: both teams' officials and both clubs' contacts", () => {
    for (const event of ["approved", "refused", "moved"] as const) {
      expect(emails(postponementMailRecipients(event, { ...base, requestingSide: "HOME" }))).toEqual([
        "home-captain@x",
        "home-mail@x",
        "away-captain@x",
        "home-club@x",
        "away-club@x",
      ]);
    }
  });
});

describe("teamClubContacts (a joint team's second club, SVW WTO § 7)", () => {
  const club = (email: string | null) => ({ contactName: null, contactEmail: email });

  it("the club's contact, then the second club's", () => {
    expect(emails(teamClubContacts({ leagueClub: club("main@x"), secondLeagueClub: club("second@x") }))).toEqual(["main@x", "second@x"]);
  });

  it("no second club, no club or no address: nobody", () => {
    expect(emails(teamClubContacts({ leagueClub: club("main@x"), secondLeagueClub: null }))).toEqual(["main@x"]);
    expect(emails(teamClubContacts({ leagueClub: null, secondLeagueClub: club(null) }))).toEqual([]);
  });

  it("a decided postponement reaches the second club of a joint team", () => {
    const clubContacts = [
      ...teamClubContacts({ leagueClub: club("home-club@x"), secondLeagueClub: club("home-second@x") }),
      ...teamClubContacts({ leagueClub: club("away-club@x"), secondLeagueClub: null }),
    ];
    expect(emails(postponementMailRecipients("approved", { ...base, clubContacts, requestingSide: "HOME" }))).toContain("home-second@x");
  });
});

describe("nextSeasonRecipients", () => {
  it("the officials, plus a joint team's second club tagged with the team", () => {
    const officials = [{ teamId: "t1", email: "captain@x", name: "C" }];
    const teams = [
      { id: "t1", secondLeagueClub: null },
      { id: "t2", secondLeagueClub: { contactName: "Second", contactEmail: "second@x" } },
      { id: "t3", secondLeagueClub: { contactName: null, contactEmail: null } },
    ];
    expect(nextSeasonRecipients(officials, teams)).toEqual([
      { teamId: "t1", email: "captain@x", name: "C" },
      { teamId: "t2", email: "second@x", name: "Second" },
    ]);
  });
});
