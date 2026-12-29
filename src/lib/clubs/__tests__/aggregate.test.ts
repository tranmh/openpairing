import { describe, it, expect } from "vitest";
import { aggregateClubs, type ClubAggInput } from "../aggregate";

function row(over: Partial<ClubAggInput>): ClubAggInput {
  return {
    id: Math.random().toString(36).slice(2),
    rating: 0,
    fideId: null,
    nationalId: null,
    pkz: null,
    federation: null,
    club: null,
    membershipActive: null,
    listType: "DWZ",
    ...over,
  };
}

describe("aggregateClubs", () => {
  it("counts a player once even when present in both DWZ and FIDE lists", () => {
    const rows = [
      // DSB DWZ row — exports carry the player's FIDE-ID, which is what lets
      // the FIDE Standard row collapse onto the same human.
      row({
        id: "a",
        pkz: "111",
        fideId: "4600100",
        nationalId: "12345-1",
        club: "SC Göppingen",
        rating: 1800,
        listType: "DWZ",
      }),
      row({
        id: "b",
        fideId: "4600100",
        club: "SC Goeppingen",
        rating: 1900,
        listType: "FIDE_STANDARD",
      }),
    ];
    const clubs = aggregateClubs(rows);
    expect(clubs).toHaveLength(1);
    expect(clubs[0].memberCount).toBe(1);
  });

  it("separates DWZ and Elo aggregates", () => {
    const clubs = aggregateClubs([
      row({ id: "a", pkz: "1", nationalId: "500-1", club: "TSV", rating: 1600, listType: "DWZ" }),
      row({ id: "b", pkz: "2", nationalId: "500-2", club: "TSV", rating: 2000, listType: "DWZ" }),
      row({ id: "c", fideId: "9001", club: "TSV", rating: 2200, listType: "FIDE_STANDARD" }),
    ]);
    expect(clubs).toHaveLength(1);
    const c = clubs[0];
    expect(c.avgDwz).toBe(1800); // (1600 + 2000) / 2
    expect(c.topDwz).toBe(2000);
    expect(c.avgElo).toBe(2200);
    expect(c.topElo).toBe(2200);
  });

  it("ignores FIDE Rapid/Blitz for Elo aggregates (Standard only)", () => {
    const clubs = aggregateClubs([
      row({ id: "a", fideId: "1", club: "X", rating: 2500, listType: "FIDE_RAPID" }),
      row({ id: "b", fideId: "2", club: "X", rating: 2400, listType: "FIDE_BLITZ" }),
    ]);
    expect(clubs[0].avgElo).toBeNull();
    expect(clubs[0].topElo).toBeNull();
  });

  it("groups DSB rows by vkz regardless of club-name spelling", () => {
    const clubs = aggregateClubs([
      row({ id: "a", pkz: "1", nationalId: "777-1", club: "SC Köln" }),
      row({ id: "b", pkz: "2", nationalId: "777-2", club: "SC Koeln" }),
    ]);
    expect(clubs).toHaveLength(1);
    expect(clubs[0].zps).toBe("777");
    expect(clubs[0].memberCount).toBe(2);
  });

  it("prefers the active-membership club name", () => {
    const clubs = aggregateClubs([
      row({ id: "a", pkz: "1", nationalId: "9-1", club: "Old Name", membershipActive: false }),
      row({ id: "b", pkz: "2", nationalId: "9-2", club: "Old Name", membershipActive: false }),
      row({ id: "c", pkz: "3", nationalId: "9-3", club: "Canonical Name", membershipActive: true }),
    ]);
    expect(clubs[0].name).toBe("Canonical Name");
  });

  it("picks the most common federation", () => {
    const clubs = aggregateClubs([
      row({ id: "a", pkz: "1", nationalId: "2-1", club: "C", federation: "GER" }),
      row({ id: "b", pkz: "2", nationalId: "2-2", club: "C", federation: "GER" }),
      row({ id: "c", pkz: "3", nationalId: "2-3", club: "C", federation: "AUT" }),
    ]);
    expect(clubs[0].federation).toBe("GER");
  });

  it("folds FIDE-only members into the DSB club sharing their name", () => {
    const clubs = aggregateClubs([
      row({ id: "a", pkz: "1", nationalId: "500-1", club: "SV Werder", rating: 1700, listType: "DWZ" }),
      // FIDE-only player at the same club (no pkz) — must not split off.
      row({ id: "b", fideId: "9001", club: "SV Werder", rating: 2100, listType: "FIDE_STANDARD" }),
    ]);
    expect(clubs).toHaveLength(1);
    expect(clubs[0].zps).toBe("500");
    expect(clubs[0].memberCount).toBe(2);
    expect(clubs[0].avgElo).toBe(2100);
  });

  it("keeps a FIDE-only club separate when no DSB club shares its name", () => {
    const clubs = aggregateClubs([
      row({ id: "a", fideId: "9001", club: "Foreign Club", rating: 2100, listType: "FIDE_STANDARD" }),
    ]);
    expect(clubs).toHaveLength(1);
    expect(clubs[0].clubKey).toBe("name:foreign club");
    expect(clubs[0].zps).toBeNull();
  });

  it("attaches member Elo by FIDE-ID even when the FIDE row isn't in the group", () => {
    // DSB member with a FIDE-ID but no in-group FIDE row (their FIDE entry
    // carries no matching club name, the usual German case).
    const eloByFideId = new Map([["F1", 2400]]);
    const clubs = aggregateClubs(
      [
        row({ id: "a", pkz: "1", nationalId: "500-1", club: "SV X", fideId: "F1", rating: 2000, listType: "DWZ" }),
        row({ id: "b", pkz: "2", nationalId: "500-2", club: "SV X", rating: 1500, listType: "DWZ" }),
      ],
      eloByFideId,
    );
    expect(clubs).toHaveLength(1);
    expect(clubs[0].avgElo).toBe(2400); // only the FIDE-ID'd member contributes
    expect(clubs[0].topElo).toBe(2400);
    expect(clubs[0].avgDwz).toBe(1750); // (2000 + 1500) / 2, unaffected
  });

  it("does not double-count Elo already present from an in-group FIDE row", () => {
    const eloByFideId = new Map([["F1", 9999]]); // would skew the average if double-counted
    const clubs = aggregateClubs(
      [
        row({ id: "a", pkz: "1", nationalId: "7-1", club: "C", fideId: "F1", rating: 1800, listType: "DWZ" }),
        row({ id: "b", fideId: "F1", club: "C", rating: 2100, listType: "FIDE_STANDARD" }),
      ],
      eloByFideId,
    );
    // The in-group FIDE_STANDARD row (2100) wins; the map value is ignored
    // because this member's Elo is already counted.
    expect(clubs[0].avgElo).toBe(2100);
  });

  it("skips rows with no club information", () => {
    const clubs = aggregateClubs([row({ id: "a", club: null, pkz: null })]);
    expect(clubs).toHaveLength(0);
  });

  it("leaves aggregates null when no rated rows exist", () => {
    const clubs = aggregateClubs([
      row({ id: "a", pkz: "1", nationalId: "3-1", club: "C", rating: 0 }),
    ]);
    expect(clubs[0].avgDwz).toBeNull();
    expect(clubs[0].topDwz).toBeNull();
  });
});
