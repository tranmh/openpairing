import { describe, test, expect } from "vitest";
import { mapMembership, type RawMembershipRow } from "../map-membership";

const persons = (id: number) => (id === 4711 ? "10012345" : null);
const orgs = (id: number) => (id === 55 ? "C0101" : null);

const base: RawMembershipRow = {
  id: 88001,
  person: 4711,
  organisation: 55,
  spielernummer: 42,
  von: "2012-07-01",
  bis: null,
  stat1: "A",
  stat2: null,
  status: 1,
};

describe("mapMembership", () => {
  test("maps an open membership period", () => {
    const result = mapMembership(base, persons, orgs);
    expect(result.kind).toBe("mapped");
    if (result.kind !== "mapped") return;
    expect(result.membership).toEqual({
      legacyId: 88001,
      pkz: "10012345",
      clubVkz: "C0101",
      spielernummer: "42",
      von: new Date("2012-07-01T00:00:00.000Z"),
      bis: null,
    });
  });

  test("maps a closed period and normalizes the zero-date", () => {
    const result = mapMembership(
      { ...base, von: "0000-00-00", bis: "2015-06-30" },
      persons,
      orgs,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.membership).toMatchObject({
      von: null,
      bis: new Date("2015-06-30T00:00:00.000Z"),
    });
  });

  test("skips memberships of Datenschutz-excluded persons", () => {
    expect(mapMembership({ ...base, person: 999 }, persons, orgs)).toEqual({
      kind: "skipped",
      reason: "unknown-person",
    });
  });

  test("skips memberships whose club has no VKZ", () => {
    expect(mapMembership({ ...base, organisation: 1 }, persons, orgs)).toEqual({
      kind: "skipped",
      reason: "unknown-club",
    });
  });

  test("skips a row without a legacy id", () => {
    expect(mapMembership({ ...base, id: "" }, persons, orgs)).toEqual({
      kind: "skipped",
      reason: "no-legacy-id",
    });
  });

  test("nulls an empty Spielernummer", () => {
    const result = mapMembership({ ...base, spielernummer: "" }, persons, orgs);
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.membership.spielernummer).toBeNull();
  });
});
