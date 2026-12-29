import { describe, test, expect } from "vitest";
import { mapTournament, type RawTournamentRow } from "../map-tournament";

const base: RawTournamentRow = {
  id: 900123,
  tname: "Bezirksliga Neckar-Fils 2018/19",
  tcode: "B718-A08-BEL",
  rounds: 9,
  finishedOn: "2019-03-31",
  computedOn: "2019-04-07 21:15:00",
  idOrganisation: 55,
};

const orgs = (id: number) => (id === 55 ? "C0301" : null);

describe("mapTournament", () => {
  test("maps a full row and resolves the VKZ", () => {
    const result = mapTournament(base, orgs);
    expect(result.kind).toBe("mapped");
    if (result.kind !== "mapped") return;
    expect(result.tournament).toEqual({
      legacyId: 900123,
      tcode: "B718-A08-BEL",
      name: "Bezirksliga Neckar-Fils 2018/19",
      organisationVkz: "C0301",
      rounds: 9,
      finishedOn: new Date("2019-03-31T00:00:00.000Z"),
      computedOn: new Date("2019-04-07T21:15:00.000Z"),
      observedAt: new Date("2019-04-07T21:15:00.000Z"),
    });
  });

  test("observedAt falls back to finishedOn when computedOn is missing", () => {
    const result = mapTournament({ ...base, computedOn: null }, orgs);
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.tournament.observedAt).toEqual(
      new Date("2019-03-31T00:00:00.000Z"),
    );
  });

  test("observedAt is null when both dates are missing or zero-dates", () => {
    const result = mapTournament(
      { ...base, computedOn: "0000-00-00 00:00:00", finishedOn: null },
      orgs,
    );
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.tournament.observedAt).toBeNull();
  });

  test("unknown organisation leaves the VKZ null", () => {
    const result = mapTournament({ ...base, idOrganisation: 999 }, orgs);
    if (result.kind !== "mapped") throw new Error("expected mapped");
    expect(result.tournament.organisationVkz).toBeNull();
  });

  test("name falls back to the tcode, then to the legacy id", () => {
    const withCode = mapTournament({ ...base, tname: "  " }, orgs);
    if (withCode.kind !== "mapped") throw new Error("expected mapped");
    expect(withCode.tournament.name).toBe("B718-A08-BEL");

    const bare = mapTournament({ ...base, tname: null, tcode: null }, orgs);
    if (bare.kind !== "mapped") throw new Error("expected mapped");
    expect(bare.tournament.name).toBe("Turnier 900123");
  });

  test("skips a row without a legacy id", () => {
    expect(mapTournament({ ...base, id: "abc" }, orgs)).toEqual({
      kind: "skipped",
      reason: "no-legacy-id",
    });
  });
});
