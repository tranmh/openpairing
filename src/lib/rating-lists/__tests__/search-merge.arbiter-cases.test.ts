/**
 * The arbiter's player picker: one row per human, with every rating the
 * human holds. Built by hand from the merge rules in search-merge.ts:
 * identity fideId → pkz → nationalId (never "-0"), then a cross-provider
 * name + birth-year fallback.
 */
import {
  identityKeyFor,
  mergeRawEntries,
  sortMergedEntries,
  type RawSearchEntry,
} from "../search-merge";

let seq = 0;
function row(overrides: Partial<RawSearchEntry>): RawSearchEntry {
  seq++;
  return {
    id: `e${seq}`,
    name: "Muster,Max",
    title: null,
    rating: 1500,
    fideId: null,
    nationalId: null,
    pkz: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    kFactor: null,
    dwzIndex: null,
    membershipActive: null,
    ratingList: { type: "DWZ", validityPeriod: "202601" },
    ...overrides,
  };
}
const dwz = (o: Partial<RawSearchEntry>) => row({ ratingList: { type: "DWZ", validityPeriod: "202601" }, ...o });
const std = (o: Partial<RawSearchEntry>) => row({ ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" }, ...o });
const rapid = (o: Partial<RawSearchEntry>) => row({ ratingList: { type: "FIDE_RAPID", validityPeriod: "2026-01" }, ...o });
const blitz = (o: Partial<RawSearchEntry>) => row({ ratingList: { type: "FIDE_BLITZ", validityPeriod: "2026-01" }, ...o });
const nat = (o: Partial<RawSearchEntry>) => row({ ratingList: { type: "NATIONAL", validityPeriod: null }, ...o });

describe("identityKeyFor — which id makes a human", () => {
  it("a DWZ row that carries a FIDE id keys on the FIDE id (joins the FIDE rows)", () => {
    expect(identityKeyFor(dwz({ fideId: "4100018", pkz: "10001", nationalId: "C0101-12" }))).toBe("fide:4100018");
  });
  it("pkz beats the per-club national id (two clubs, one person)", () => {
    expect(identityKeyFor(dwz({ pkz: "10001", nationalId: "C0101-12" }))).toBe("pkz:10001");
  });
  it("a national id ending in -10 is a real member number, not the -0 placeholder", () => {
    expect(identityKeyFor(nat({ nationalId: "C0101-10" }))).toBe("nat:C0101-10");
  });
  it("the -0 placeholder falls back to the row id", () => {
    const r = nat({ nationalId: "C0101-0" });
    expect(identityKeyFor(r)).toBe(`eid:${r.id}`);
  });
});

describe("mergeRawEntries — the same human in four lists", () => {
  it("DWZ + Standard + Rapid + Blitz with one FIDE id → one row, four ratings", () => {
    const merged = mergeRawEntries([
      dwz({ fideId: "24600000", pkz: "1", rating: 2010 }),
      std({ fideId: "24600000", rating: 2105 }),
      rapid({ fideId: "24600000", rating: 2050 }),
      blitz({ fideId: "24600000", rating: 1990 }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].ratings).toEqual({ DWZ: 2010, FIDE_STANDARD: 2105, FIDE_RAPID: 2050, FIDE_BLITZ: 1990 });
    expect(merged[0].sources.map((s) => s.type)).toEqual(["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ", "DWZ"]);
  });

  it("an unrated DWZ row (rating 0) still shows as DWZ 0, not dropped", () => {
    const merged = mergeRawEntries([dwz({ pkz: "5", rating: 0 })]);
    expect(merged[0].ratings).toEqual({ DWZ: 0 });
  });

  it("title: the FIDE Standard title wins over a stale DWZ title", () => {
    const merged = mergeRawEntries([dwz({ fideId: "1", title: "FM" }), std({ fideId: "1", title: "IM" })]);
    expect(merged[0].title).toBe("IM");
  });

  it("title: a WGM on the FIDE row is shown even when DWZ has none", () => {
    const merged = mergeRawEntries([dwz({ fideId: "2", title: null }), std({ fideId: "2", title: "WGM" })]);
    expect(merged[0].title).toBe("WGM");
  });

  it("title: an empty-string title on Standard falls through to the Rapid row's CM", () => {
    const merged = mergeRawEntries([std({ fideId: "3", title: "" }), rapid({ fideId: "3", title: "CM" })]);
    expect(merged[0].title).toBe("CM");
  });

  it("federation from FIDE Standard beats the DWZ row's", () => {
    const merged = mergeRawEntries([dwz({ fideId: "4", federation: "GER" }), std({ fideId: "4", federation: "AUT" })]);
    expect(merged[0].federation).toBe("AUT");
  });

  it("dwzIndex is taken from the DWZ row, never invented for FIDE-only humans", () => {
    expect(mergeRawEntries([std({ fideId: "5" })])[0].dwzIndex).toBeNull();
    expect(mergeRawEntries([dwz({ fideId: "5", dwzIndex: 42 }), std({ fideId: "5" })])[0].dwzIndex).toBe(42);
  });

  it("a DWZ index of 0 is kept (first evaluation), not treated as missing", () => {
    expect(mergeRawEntries([dwz({ pkz: "6", dwzIndex: 0 })])[0].dwzIndex).toBe(0);
  });

  it("the -0 placeholder never collapses two members of one club", () => {
    const merged = mergeRawEntries([
      nat({ name: "A,A", nationalId: "C0101-0" }),
      nat({ name: "B,B", nationalId: "C0101-0" }),
      nat({ name: "C,C", nationalId: "C0101-0" }),
    ]);
    expect(merged).toHaveLength(3);
  });

  it("same name, different FIDE ids, no birth year → two humans", () => {
    const merged = mergeRawEntries([std({ name: "Kim, Lee", fideId: "10" }), std({ name: "Kim, Lee", fideId: "11" })]);
    expect(merged).toHaveLength(2);
  });
});

describe("mergeRawEntries — club memberships (one DSB person, several clubs)", () => {
  it("passive first, active second → the active club and its member number are shown", () => {
    const merged = mergeRawEntries([
      dwz({ pkz: "77", nationalId: "C0327-5", club: "SV Esslingen", membershipActive: false }),
      dwz({ pkz: "77", nationalId: "C0317-14", club: "SF Plochingen", membershipActive: true }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].club).toBe("SF Plochingen");
    expect(merged[0].nationalId).toBe("C0317-14");
  });

  it("an active membership without a club name does not blank the club; nationalId still from the active row", () => {
    const merged = mergeRawEntries([
      dwz({ pkz: "78", nationalId: "C0327-5", club: "SV Esslingen", membershipActive: false }),
      dwz({ pkz: "78", nationalId: "C0317-14", club: null, membershipActive: true }),
    ]);
    expect(merged[0].club).toBe("SV Esslingen");
    expect(merged[0].nationalId).toBe("C0317-14");
  });

  it("two passive memberships only (data gap) → first in list order", () => {
    const merged = mergeRawEntries([
      dwz({ pkz: "79", nationalId: "A-1", club: "Club A", membershipActive: false }),
      dwz({ pkz: "79", nationalId: "B-2", club: "Club B", membershipActive: false }),
    ]);
    expect(merged[0].club).toBe("Club A");
    expect(merged[0].nationalId).toBe("A-1");
  });

  it("the per-person DWZ is one value even with three membership rows", () => {
    const merged = mergeRawEntries([
      dwz({ pkz: "80", nationalId: "A-1", rating: 1650 }),
      dwz({ pkz: "80", nationalId: "B-2", rating: 1650 }),
      dwz({ pkz: "80", nationalId: "C-3", rating: 1650 }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].ratings).toEqual({ DWZ: 1650 });
    expect(merged[0].sources).toHaveLength(3);
  });
});

describe("mergeRawEntries — name + birth-year fallback across DSB and FIDE", () => {
  it("DSB 'Schröder,Jörg' 1971 and FIDE 'Schroeder, Joerg' 1971 → one human, German spelling shown", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Schröder,Jörg", pkz: "90", birthDate: "1971", rating: 1890 }),
      std({ name: "Schroeder, Joerg", fideId: "4600001", birthDate: "1971", rating: 1950 }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe("Schröder,Jörg");
    expect(merged[0].identityKey).toBe("fide:4600001");
    expect(merged[0].ratings).toEqual({ DWZ: 1890, FIDE_STANDARD: 1950 });
    expect(merged[0].fideId).toBe("4600001");
    expect(merged[0].pkz).toBe("90");
  });

  it("all-caps FIDE surname still merges (case-insensitive fold)", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Weiß,Anna", pkz: "91", birthDate: "2008" }),
      std({ name: "WEISS, Anna", fideId: "4600002", birthDate: "2008" }),
    ]);
    expect(merged).toHaveLength(1);
  });

  it("different birth years never merge, even with identical names", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Thomas", pkz: "92", birthDate: "1965" }),
      std({ name: "Mueller, Thomas", fideId: "4600003", birthDate: "1966" }),
    ]);
    expect(merged).toHaveLength(2);
  });

  it("two DSB persons Müller,Thomas 1965 + one FIDE Mueller, Thomas 1965: ambiguous → all three stay visible", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Thomas", pkz: "93", birthDate: "1965", club: "SK Ulm" }),
      dwz({ name: "Müller,Thomas", pkz: "94", birthDate: "1965", club: "SC Kiel" }),
      std({ name: "Mueller, Thomas", fideId: "4600004", birthDate: "1965" }),
    ]);
    expect(merged).toHaveLength(3);
    expect(merged.map((m) => m.club ?? "-").sort()).toEqual(["-", "SC Kiel", "SK Ulm"]);
  });

  it("two FIDE humans with one name and birth year + one DSB row: ambiguous → three rows, no FIDE id lost", () => {
    const merged = mergeRawEntries([
      std({ name: "Kumar, Raj", fideId: "5000001", birthDate: "1990" }),
      std({ name: "Kumar, Raj", fideId: "5000002", birthDate: "1990" }),
      dwz({ name: "Kumar,Raj", pkz: "95", birthDate: "1990" }),
    ]);
    expect(merged).toHaveLength(3);
    expect(merged.map((m) => m.fideId).filter(Boolean).sort()).toEqual(["5000001", "5000002"]);
  });

  it("a hyphenated double name must match exactly: 'Meyer-Lüdenscheid' ≠ 'Meyer'", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Meyer-Lüdenscheid,Eva", pkz: "96", birthDate: "1980" }),
      std({ name: "Meyer, Eva", fideId: "4600005", birthDate: "1980" }),
    ]);
    expect(merged).toHaveLength(2);
  });

  it("the NATIONAL custom list merges with FIDE by name + year like DWZ does", () => {
    const merged = mergeRawEntries([
      nat({ name: "Kovač,Ivan", nationalId: "SLO-77", birthDate: "1975" }),
      std({ name: "Kovač, Ivan", fideId: "14600006", birthDate: "1975" }),
    ]);
    expect(merged).toHaveLength(1);
  });
});

describe("sortMergedEntries — the picker's order", () => {
  function m(name: string, key: string) {
    return mergeRawEntries([std({ name, fideId: key })])[0];
  }

  it("Ä sorts like Ae (DIN 5007-2 style): Aebi < Äpfel < Afra", () => {
    const sorted = sortMergedEntries([m("Afra, B", "3"), m("Äpfel, A", "2"), m("Aebi, C", "1")]);
    expect(sorted.map((e) => e.name)).toEqual(["Aebi, C", "Äpfel, A", "Afra, B"]);
  });

  it("case does not split a surname: 'de Vries' and 'De Vries' sit together", () => {
    const sorted = sortMergedEntries([m("Dorn, A", "1"), m("De Vries, B", "2"), m("de Vries, A", "3")]);
    expect(sorted.map((e) => e.name)).toEqual(["de Vries, A", "De Vries, B", "Dorn, A"]);
  });

  it("surname before first name: 'Berg,Zoe' before 'Bergmann,Anna'", () => {
    const sorted = sortMergedEntries([m("Bergmann,Anna", "1"), m("Berg,Zoe", "2")]);
    expect(sorted.map((e) => e.name)).toEqual(["Berg,Zoe", "Bergmann,Anna"]);
  });
});

describe("academic titles in the DSB name (\"Müller,Hans,Dr.\") — matching only", () => {
  it("DSB 'Müller,Hans,Dr.' and FIDE 'Mueller, Hans', same birth year → one row", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Hans,Dr.", pkz: "10001", birthDate: "1960", rating: 1900 }),
      std({ name: "Mueller, Hans", fideId: "4600001", birthDate: "1960", rating: 1950 }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].ratings).toMatchObject({ DWZ: 1900, FIDE_STANDARD: 1950 });
  });

  it.each(["Schmidt,Eva,Prof. Dr.", "Schmidt,Eva,Dipl.-Ing.", "Schmidt,Eva,Dr. med.", "Schmidt, Dr. Eva", "Schmidt,Eva,Dr.-Ing."])(
    "%j merges with FIDE 'Schmidt, Eva'",
    (dsbName) => {
      const merged = mergeRawEntries([
        dwz({ name: dsbName, pkz: "2", birthDate: "1975" }),
        std({ name: "Schmidt, Eva", fideId: "9", birthDate: "1975" }),
      ]);
      expect(merged).toHaveLength(1);
    },
  );

  it("the title stays in the shown name: the DSB spelling (with umlauts) is displayed as on the list", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Hans,Dr.", pkz: "10001", birthDate: "1960" }),
      std({ name: "Mueller, Hans", fideId: "4600001", birthDate: "1960" }),
    ]);
    expect(merged[0].name).toContain("Müller");
  });

  it("a different birth year still keeps the two apart, title or not", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Hans,Dr.", pkz: "10001", birthDate: "1960" }),
      std({ name: "Mueller, Hans", fideId: "4600001", birthDate: "1961" }),
    ]);
    expect(merged).toHaveLength(2);
  });

  it("a DSB row with its own FIDE id never merges with a FIDE row of another id, whatever the name", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Hans,Dr.", pkz: "10001", fideId: "4600002", birthDate: "1960" }),
      std({ name: "Mueller, Hans", fideId: "4600001", birthDate: "1960" }),
    ]);
    expect(merged).toHaveLength(2);
  });

  it("an initial is not a title: 'Meier,H.' does not match 'Meier'", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Meier,H.", pkz: "1", birthDate: "1950" }),
      std({ name: "Meier", fideId: "2", birthDate: "1950" }),
    ]);
    expect(merged).toHaveLength(2);
  });

  it("two DSB doctors with the same name and year against one FIDE row: ambiguous, nothing merged", () => {
    const merged = mergeRawEntries([
      dwz({ name: "Müller,Hans,Dr.", pkz: "1", birthDate: "1960" }),
      dwz({ name: "Müller,Hans", pkz: "2", birthDate: "1960" }),
      std({ name: "Mueller, Hans", fideId: "3", birthDate: "1960" }),
    ]);
    expect(merged).toHaveLength(3);
  });
});
