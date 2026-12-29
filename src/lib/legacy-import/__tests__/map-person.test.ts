import { describe, test, expect } from "vitest";
import {
  mapPerson,
  membershipFallbackKey,
  normalizeSex,
  type MembershipKeyLookup,
  type RawPersonRow,
} from "../map-person";

const base: RawPersonRow = {
  id: 4711,
  pkz: "10012345",
  name: "Mustermann",
  vorname: "Erika",
  geburtsdatum: "1975-04-03",
  titel: "FM",
  geschlecht: "W",
  nation: "ger",
  idfide: 4650000,
  datenschutz: 0,
  verstorben: 0,
  status: "A",
};

describe("mapPerson", () => {
  test("maps a plain person row", () => {
    const result = mapPerson(base);
    expect(result).toEqual({
      kind: "mapped",
      keySource: "pkz",
      person: {
        pkz: "10012345",
        name: "Mustermann",
        vorname: "Erika",
        birthYear: 1975,
        sex: "F",
        title: "FM",
        nation: "GER",
        fideId: "4650000",
      },
    });
  });

  test("nulls out empty optional columns and the 0 FIDE id", () => {
    const result = mapPerson({
      ...base,
      vorname: "",
      titel: "  ",
      nation: null,
      idfide: 0,
      geburtsdatum: "0000-00-00",
      geschlecht: "",
    });
    expect(result.kind).toBe("mapped");
    if (result.kind !== "mapped") return;
    expect(result.person).toMatchObject({
      vorname: null,
      title: null,
      nation: null,
      fideId: null,
      birthYear: null,
      sex: null,
    });
  });

  describe("Datenschutz gate", () => {
    test.each([
      ["tinyint 1", 1],
      ["boolean true", true],
      ["string '1'", "1"],
      ["string 'J'", "J"],
      ["string 'ja'", "ja"],
    ])("excludes datenschutz as %s", (_label, flag) => {
      expect(mapPerson({ ...base, datenschutz: flag })).toEqual({
        kind: "excluded",
        reason: "datenschutz",
      });
    });

    test.each([
      ["tinyint 0", 0],
      ["boolean false", false],
      ["null", null],
      ["empty string", ""],
      ["string 'N'", "N"],
    ])("keeps datenschutz as %s", (_label, flag) => {
      expect(mapPerson({ ...base, datenschutz: flag }).kind).toBe("mapped");
    });

    test("excludes verstorben rows", () => {
      expect(mapPerson({ ...base, verstorben: 1 })).toEqual({
        kind: "excluded",
        reason: "verstorben",
      });
    });

    test("datenschutz wins over a missing pkz — no residue leak", () => {
      expect(mapPerson({ ...base, pkz: null, datenschutz: 1 })).toEqual({
        kind: "excluded",
        reason: "datenschutz",
      });
    });
  });

  describe("missing PKZ", () => {
    const lookup: MembershipKeyLookup = (id) =>
      id === 4711 ? { vkz: "C0101", spielernummer: 42 } : null;

    test("falls back to VKZ-Spielernummer", () => {
      const result = mapPerson({ ...base, pkz: null }, lookup);
      expect(result).toMatchObject({
        kind: "mapped",
        keySource: "membership-fallback",
      });
      if (result.kind !== "mapped") return;
      expect(result.person.pkz).toBe("C0101-42");
    });

    test("treats an empty-string pkz like a missing one", () => {
      const result = mapPerson({ ...base, pkz: "   " }, lookup);
      expect(result).toMatchObject({ keySource: "membership-fallback" });
    });

    test("is unmatchable residue without a membership", () => {
      expect(mapPerson({ ...base, pkz: null })).toEqual({
        kind: "unmatchable",
        reason: "no-pkz",
      });
    });

    test("is unmatchable when the membership lacks a Spielernummer", () => {
      const partial: MembershipKeyLookup = () => ({
        vkz: "C0101",
        spielernummer: null,
      });
      expect(mapPerson({ ...base, pkz: null }, partial)).toEqual({
        kind: "unmatchable",
        reason: "no-pkz",
      });
    });

    test("prefers the real pkz over the fallback", () => {
      const result = mapPerson(base, lookup);
      expect(result).toMatchObject({ keySource: "pkz" });
    });
  });

  test("keeps a nameless row (name is NOT NULL, so it becomes empty)", () => {
    const result = mapPerson({ ...base, name: null });
    expect(result.kind).toBe("mapped");
    if (result.kind !== "mapped") return;
    expect(result.person.name).toBe("");
  });

  test("rejects a row without a usable legacy id", () => {
    expect(mapPerson({ ...base, id: "" })).toEqual({
      kind: "unmatchable",
      reason: "no-id",
    });
  });

  test("accepts a Date birth column and rejects implausible years", () => {
    expect(
      mapPerson({ ...base, geburtsdatum: new Date(Date.UTC(1988, 0, 2)) }),
    ).toMatchObject({ person: { birthYear: 1988 } });
    expect(mapPerson({ ...base, geburtsdatum: "1499-01-01" })).toMatchObject({
      person: { birthYear: null },
    });
  });
});

describe("normalizeSex", () => {
  test.each([
    ["M", "M"],
    ["m", "M"],
    [1, "M"],
    ["W", "F"],
    ["w", "F"],
    ["F", "F"],
    [2, "F"],
    ["D", "D"],
    ["x", null],
    ["", null],
    [null, null],
  ])("%s → %s", (input, expected) => {
    expect(normalizeSex(input)).toBe(expected);
  });
});

describe("membershipFallbackKey", () => {
  test("joins vkz and Spielernummer", () => {
    expect(membershipFallbackKey({ vkz: "C0101", spielernummer: "7" })).toBe(
      "C0101-7",
    );
  });
  test("needs both halves", () => {
    expect(membershipFallbackKey({ vkz: "", spielernummer: "7" })).toBeNull();
    expect(membershipFallbackKey({ vkz: "C0101" })).toBeNull();
    expect(membershipFallbackKey(null)).toBeNull();
  });
});
