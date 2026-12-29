import { describe, expect, it } from "vitest";
import {
  matchFactsLine,
  NO_MATCH_FACTS,
  plainDateTime,
  calendarSequence,
  effectiveMatchFacts,
  matchFactsJson,
  venueSnapshotOf,
  type MatchFactColumns,
  type RoundDay,
} from "../match-facts";

const NONE: MatchFactColumns = {
  scheduledAt: null,
  venueId: null,
  venueNumber: null,
  venueName: null,
  venueAddress: null,
  hostClubId: null,
  postponedFrom: null,
  clubRemark: null,
  directorRemark: null,
  factsChangedAt: null,
};

const day = (over: Partial<RoundDay> = {}): RoundDay => ({
  roundNumber: 1,
  dateTime: new Date("2026-10-04T12:00:00Z"),
  isCentral: false,
  centralVenueId: null,
  centralVenueNumber: null,
  centralVenueName: null,
  centralVenueAddress: null,
  updatedAt: null,
  ...over,
});

const club = { clubId: "c1", venue: { id: "v1", number: 1, name: "Clubhouse", address: "Main St 1, Town" } };

describe("effectiveMatchFacts", () => {
  it("takes the round's date and the home club's first venue when the match names none", () => {
    const f = effectiveMatchFacts(NONE, day(), club);
    expect(f.at?.toISOString()).toBe("2026-10-04T12:00:00.000Z");
    expect(f.dateSource).toBe("round");
    expect(f.venue).toEqual({ number: 1, name: "Clubhouse", address: "Main St 1, Town" });
    expect(f.venueSource).toBe("homeClub");
    expect(f.venueId).toBe("v1");
    expect(f.hostClubId).toBe("c1");
    expect(f.postponed).toBe(false);
  });

  it("prefers the central venue of a central round over the home club's", () => {
    const f = effectiveMatchFacts(
      NONE,
      day({ isCentral: true, centralVenueId: "v9", centralVenueName: "Town hall", centralVenueNumber: 2 }),
      club,
    );
    expect(f.venue?.name).toBe("Town hall");
    expect(f.venueSource).toBe("central");
    expect(f.central).toBe(true);
  });

  it("prefers the match's own date and venue over everything", () => {
    const f = effectiveMatchFacts(
      {
        ...NONE,
        scheduledAt: new Date("2026-10-11T13:00:00Z"),
        venueId: "v2",
        venueName: "School",
        venueNumber: 2,
        hostClubId: "c2",
        postponedFrom: new Date("2026-10-04T12:00:00Z"),
      },
      day({ isCentral: true, centralVenueName: "Town hall" }),
      club,
    );
    expect(f.at?.toISOString()).toBe("2026-10-11T13:00:00.000Z");
    expect(f.dateSource).toBe("match");
    expect(f.venue?.name).toBe("School");
    expect(f.venueSource).toBe("match");
    expect(f.hostClubId).toBe("c2");
    expect(f.postponed).toBe(true);
  });

  it("has no date and no venue without a round day and a club (an offline division keeps the snapshot)", () => {
    expect(effectiveMatchFacts(NONE, null, null)).toMatchObject({ at: null, dateSource: null, venue: null, hostClubId: null });
    const offline = effectiveMatchFacts({ ...NONE, venueName: "Deleted hall", venueId: null }, null, null);
    expect(offline.venue?.name).toBe("Deleted hall");
  });

  it("ignores a central flag without a venue name (falls back to the home club)", () => {
    expect(effectiveMatchFacts(NONE, day({ isCentral: true }), club).venueSource).toBe("homeClub");
  });
});

describe("calendarSequence", () => {
  it("is 0 before any change and grows with the latest change", () => {
    expect(calendarSequence([null, undefined])).toBe(0);
    const a = calendarSequence([new Date("2026-01-01T00:00:00Z")]);
    const b = calendarSequence([new Date("2026-01-01T00:00:00Z"), new Date("2026-02-01T00:00:00Z")]);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(Number.isSafeInteger(b) && b < 2 ** 31).toBe(true);
  });

  it("follows the round day's change too", () => {
    const f = effectiveMatchFacts(NONE, day({ updatedAt: new Date("2026-03-01T00:00:00Z") }), null);
    expect(f.sequence).toBe(calendarSequence([new Date("2026-03-01T00:00:00Z")]));
  });
});

describe("helpers", () => {
  it("joins street and city into one address", () => {
    expect(venueSnapshotOf({ number: 3, name: "Hall", address: " Road 2 ", city: "Ulm" })).toEqual({ number: 3, name: "Hall", address: "Road 2, Ulm" });
    expect(venueSnapshotOf({ number: 3, name: "Hall", address: null, city: null }).address).toBeNull();
  });

  it("serialises the facts; remarks only when a surface opts in, the director's only internally (review finding 8)", () => {
    const f = effectiveMatchFacts({ ...NONE, clubRemark: "Parking behind", directorRemark: "Moved" }, day(), null);
    expect(matchFactsJson(f)).toMatchObject({ clubRemark: null, directorRemark: null, at: "2026-10-04T12:00:00.000Z" });
    expect(matchFactsJson(f, { remarks: "none" })).toMatchObject({ clubRemark: null, directorRemark: null });
    expect(matchFactsJson(f, { remarks: "public" })).toMatchObject({ clubRemark: "Parking behind", directorRemark: null });
    expect(matchFactsJson(f, { remarks: "internal" })).toMatchObject({ clubRemark: "Parking behind", directorRemark: "Moved" });
  });
});

describe("matchFactsLine (Excel / report line)", () => {
  it("date and venue in the leagues' time zone; nothing known: null", () => {
    expect(plainDateTime(new Date("2027-02-14T09:00:00Z"))).toBe("2027-02-14 10:00");
    expect(plainDateTime(new Date("2027-07-14T09:00:00Z"))).toBe("2027-07-14 11:00");
    expect(matchFactsLine(null)).toBeNull();
    expect(matchFactsLine(NO_MATCH_FACTS)).toBeNull();
    expect(
      matchFactsLine({
        ...NO_MATCH_FACTS,
        at: new Date("2027-02-14T09:00:00Z"),
        venue: { number: 1, name: "Rathaus", address: "Marktplatz 1" },
      }),
    ).toBe("2027-02-14 10:00, Rathaus, Marktplatz 1");
  });

  it("says when and from where a match was postponed", () => {
    expect(
      matchFactsLine({
        ...NO_MATCH_FACTS,
        at: new Date("2027-03-01T18:30:00Z"),
        postponed: true,
        postponedFrom: new Date("2027-02-14T09:00:00Z"),
      }),
    ).toBe("2027-03-01 19:30 (postponed from 2027-02-14 10:00)");
  });
});

describe("live venue rows (Phase 3 review findings 6, 14, 17)", () => {
  const live = new Map([
    ["v1", { number: 1, name: "Renamed hall", address: "New road 2", updatedAt: new Date("2026-09-15T00:00:00Z") }],
    ["v9", { number: 2, name: "Central live", address: null, updatedAt: new Date("2026-09-20T00:00:00Z") }],
  ]);

  it("prefers the live row of the match's venue over its snapshot; the snapshot is the fallback", () => {
    const m = { ...NONE, venueId: "v1", venueNumber: 1, venueName: "Old hall", venueAddress: "Old road 1" };
    expect(effectiveMatchFacts(m, day(), null, live).venue).toEqual({ number: 1, name: "Renamed hall", address: "New road 2" });
    // A deleted venue (no live row) or an offline copy: the snapshot.
    expect(effectiveMatchFacts(m, day(), null).venue).toEqual({ number: 1, name: "Old hall", address: "Old road 1" });
  });

  it("prefers the live row of a central round's venue", () => {
    const d = day({ isCentral: true, centralVenueId: "v9", centralVenueName: "Central old", centralVenueNumber: 2 });
    expect(effectiveMatchFacts(NONE, d, club, live).venue?.name).toBe("Central live");
  });

  it("a venue edit moves the calendar SEQUENCE", () => {
    const m = { ...NONE, venueId: "v1", venueName: "Old hall", factsChangedAt: new Date("2026-09-01T00:00:00Z") };
    const before = effectiveMatchFacts(m, day(), null).sequence;
    const after = effectiveMatchFacts(m, day(), null, live).sequence;
    expect(after).toBeGreaterThan(before);
  });

  it("the sequence counts seconds: two changes within one minute differ", () => {
    expect(calendarSequence([new Date("2026-09-01T00:00:10Z")])).toBeGreaterThan(calendarSequence([new Date("2026-09-01T00:00:00Z")]));
  });

  it("the host club's first venue is the fallback (the caller passes the host club, else the home club)", () => {
    const host = { clubId: "c2", venue: { id: "v2", number: 1, name: "Host hall", address: null } };
    const f = effectiveMatchFacts({ ...NONE, hostClubId: "c2" }, day(), host);
    expect(f).toMatchObject({ venueSource: "homeClub", venueId: "v2", hostClubId: "c2" });
  });
});

