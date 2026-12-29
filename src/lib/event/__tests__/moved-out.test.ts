import { describe, it, expect } from "vitest";
import {
  countWithoutMovedOut,
  findMovedOutRows,
  isSamePerson,
  movedOutRowSql,
  toEventPlayerRow,
  type EventPlayerRow,
} from "../moved-out";

function row(overrides: Partial<EventPlayerRow> & { id: string }): EventPlayerRow {
  return {
    active: true,
    tournamentId: "tA",
    eventId: "ev1",
    withdrawnAt: null,
    name: "Anna Example",
    birthDate: new Date("2010-05-01"),
    userId: "u1",
    fideId: "123",
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    email: "anna@example.org",
    ...overrides,
  };
}

const moved = new Date("2026-11-20T10:00:00Z");

describe("findMovedOutRows — one person, two rows in one event", () => {
  it("the withdrawn A row of a person moved to B is moved out; B counts in its place", () => {
    const a = row({ id: "a", tournamentId: "tA", active: false, withdrawnAt: moved });
    const b = row({ id: "b", tournamentId: "tB" });
    const out = findMovedOutRows([a, b]);
    expect([...out.keys()]).toEqual(["a"]);
    expect(out.get("a")).toBe(b);
    expect(countWithoutMovedOut([a, b])).toBe(1);
  });

  it("moving back: B's row is withdrawn, A's reactivated → B's row is the moved-out one", () => {
    const a = row({ id: "a", tournamentId: "tA" });
    const b = row({ id: "b", tournamentId: "tB", active: false, withdrawnAt: moved });
    expect([...findMovedOutRows([a, b]).keys()]).toEqual(["b"]);
  });

  it("moved, then withdrawn from B as well: exactly one row counts (the latest withdrawn)", () => {
    const a = row({ id: "a", tournamentId: "tA", active: false, withdrawnAt: moved });
    const b = row({ id: "b", tournamentId: "tB", active: false, withdrawnAt: new Date("2026-11-21") });
    const out = findMovedOutRows([a, b]);
    expect([...out.keys()]).toEqual(["a"]);
    expect(countWithoutMovedOut([a, b])).toBe(1);
  });

  it("two withdrawn rows withdrawn at the same time: the smaller id counts", () => {
    const a = row({ id: "a", tournamentId: "tA", active: false, withdrawnAt: moved });
    const b = row({ id: "b", tournamentId: "tB", active: false, withdrawnAt: moved });
    expect([...findMovedOutRows([a, b]).keys()]).toEqual(["b"]);
  });

  it("a normal withdrawn player without a second row is not moved out", () => {
    const a = row({ id: "a", active: false, withdrawnAt: moved });
    const other = row({ id: "x", tournamentId: "tB", name: "Bert Other", userId: "u2", fideId: "999", email: null });
    expect(findMovedOutRows([a, other]).size).toBe(0);
  });

  it("no event → never moved out", () => {
    const a = row({ id: "a", eventId: null, active: false, withdrawnAt: moved });
    const b = row({ id: "b", tournamentId: "tB", eventId: null });
    expect(findMovedOutRows([a, b]).size).toBe(0);
  });

  it("the other row in a DIFFERENT event → not moved out", () => {
    const a = row({ id: "a", active: false, withdrawnAt: moved });
    const b = row({ id: "b", tournamentId: "tB", eventId: "ev2" });
    expect(findMovedOutRows([a, b]).size).toBe(0);
  });

  it("two active rows of one person in one event (a double entry) both count", () => {
    const a = row({ id: "a" });
    const b = row({ id: "b", tournamentId: "tB" });
    expect(findMovedOutRows([a, b]).size).toBe(0);
    expect(countWithoutMovedOut([a, b])).toBe(2);
  });

  it("a missing `active` counts as active", () => {
    const a = row({ id: "a", active: undefined });
    const b = row({ id: "b", tournamentId: "tB", active: undefined });
    expect(findMovedOutRows([a, b]).size).toBe(0);
  });

  it("the other row outside the passed scope → the withdrawn row counts", () => {
    const a = row({ id: "a", active: false, withdrawnAt: moved });
    expect(findMovedOutRows([a]).size).toBe(0);
  });

  it("toEventPlayerRow flattens tournament.eventId", () => {
    const r = toEventPlayerRow({ ...row({ id: "a" }), tournament: { eventId: "ev9" } });
    expect(r.eventId).toBe("ev9");
  });
});

describe("isSamePerson", () => {
  const base = row({ id: "a" });

  it("a copied row (all identity fields equal) is the same person", () => {
    expect(isSamePerson(base, { ...base })).toBe(true);
  });

  it("FIDE id, national id or PKZ + DWZ index alone decide", () => {
    const bare = { name: "X", userId: null, email: null, birthDate: null };
    expect(isSamePerson({ ...bare, fideId: "1" }, { ...bare, name: "Y", fideId: "1" })).toBe(true);
    expect(isSamePerson({ ...bare, nationalId: "N1" }, { ...bare, nationalId: " N1 " })).toBe(true);
    expect(isSamePerson({ ...bare, pkz: "10-029", dwzIndex: 3 }, { ...bare, pkz: "10-029", dwzIndex: 3 })).toBe(true);
    expect(isSamePerson({ ...bare, pkz: "10-029", dwzIndex: 3 }, { ...bare, pkz: "10-029", dwzIndex: 4 })).toBe(false);
  });

  it("one account managing two children: same userId, different names → two people", () => {
    const kid1 = { name: "Lena Example", userId: "parent", fideId: null, email: "p@example.org" };
    const kid2 = { name: "Tom Example", userId: "parent", fideId: null, email: "p@example.org" };
    expect(isSamePerson(kid1, kid2)).toBe(false);
  });

  it("same userId and same name (no ids) → same person; names compare case- and space-insensitively", () => {
    expect(isSamePerson({ name: "Anna  Example", userId: "u1" }, { name: "anna example", userId: "u1" })).toBe(true);
  });

  it("same email and same name (no account, no ids) → same person", () => {
    expect(isSamePerson({ name: "Anna", email: "A@x.org" }, { name: "Anna", email: "a@x.org" })).toBe(true);
  });

  it("a differing id, account or birth date → two people", () => {
    expect(isSamePerson(base, { ...base, fideId: "456" })).toBe(false);
    expect(isSamePerson(base, { ...base, userId: "u2" })).toBe(false);
    expect(isSamePerson(base, { ...base, birthDate: new Date("2011-01-01") })).toBe(false);
  });

  it("nothing shared but the name → not the same person", () => {
    expect(isSamePerson({ name: "Anna" }, { name: "Anna" })).toBe(false);
  });
});

describe("movedOutRowSql", () => {
  it("binds the given aliases, the scope filter and no values", () => {
    const sql = movedOutRowSql({ player: "pl", tournament: "t", otherTournamentFilter: `mo_t."visibility" = 'PUBLISHED'` });
    expect(sql.values).toEqual([]);
    expect(sql.sql).toContain(`pl."active" = false AND t."eventId" IS NOT NULL`);
    expect(sql.sql).toContain(`mo_t."eventId" = t."eventId"`);
    expect(sql.sql).toContain(`AND (mo_t."visibility" = 'PUBLISHED')`);
  });

  it("refuses an alias that is not a plain identifier", () => {
    expect(() => movedOutRowSql({ player: `pl"; DROP`, tournament: "t" })).toThrow();
  });
});
