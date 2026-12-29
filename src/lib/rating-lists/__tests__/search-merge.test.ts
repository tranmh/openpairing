import { describe, test, expect } from "vitest";
import {
  identityKeyFor,
  mergeRawEntries,
  sortMergedEntries,
  type RawSearchEntry,
  type MergedSearchEntry,
} from "../search-merge";

function entry(overrides: Partial<RawSearchEntry>): RawSearchEntry {
  return {
    id: "e-default",
    name: "Müller,Hans",
    title: null,
    rating: 1800,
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
    ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" },
    ...overrides,
  };
}

describe("identityKeyFor — precedence", () => {
  test("prefers fideId when present", () => {
    const e = entry({ fideId: "12345", pkz: "AAA", nationalId: "70001-1" });
    expect(identityKeyFor(e)).toBe("fide:12345");
  });

  test("falls back to pkz when fideId is null", () => {
    const e = entry({ fideId: null, pkz: "AAA", nationalId: "70001-1" });
    expect(identityKeyFor(e)).toBe("pkz:AAA");
  });

  test("falls back to nationalId when fideId + pkz are null", () => {
    const e = entry({ fideId: null, pkz: null, nationalId: "70001-1" });
    expect(identityKeyFor(e)).toBe("nat:70001-1");
  });

  test("rejects the '-0' placeholder nationalId", () => {
    // '70001-0' / 'D3043-0' are DWZ "no member number" sentinels — they recur
    // across many distinct humans and must never collapse to one row.
    const e = entry({ fideId: null, pkz: null, nationalId: "70001-0", id: "x" });
    expect(identityKeyFor(e)).toBe("eid:x");
  });

  test("treats empty / whitespace ids as missing", () => {
    const e = entry({ fideId: "  ", pkz: "", nationalId: "", id: "x" });
    expect(identityKeyFor(e)).toBe("eid:x");
  });

  test("degenerate fallback to entry id", () => {
    const e = entry({ fideId: null, pkz: null, nationalId: null, id: "lonely" });
    expect(identityKeyFor(e)).toBe("eid:lonely");
  });
});

describe("mergeRawEntries", () => {
  test("collapses 3 FIDE lists for one human into one row with 3 ratings", () => {
    const raw = [
      entry({
        id: "1",
        fideId: "12345",
        rating: 2200,
        ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" },
      }),
      entry({
        id: "2",
        fideId: "12345",
        rating: 2100,
        ratingList: { type: "FIDE_RAPID", validityPeriod: "2026-01" },
      }),
      entry({
        id: "3",
        fideId: "12345",
        rating: 2050,
        ratingList: { type: "FIDE_BLITZ", validityPeriod: "2026-01" },
      }),
    ];

    const merged = mergeRawEntries(raw);

    expect(merged).toHaveLength(1);
    expect(merged[0].identityKey).toBe("fide:12345");
    expect(merged[0].ratings).toEqual({
      FIDE_STANDARD: 2200,
      FIDE_RAPID: 2100,
      FIDE_BLITZ: 2050,
    });
    expect(merged[0].sources.map((s) => s.type)).toEqual([
      "FIDE_STANDARD",
      "FIDE_RAPID",
      "FIDE_BLITZ",
    ]);
  });

  test("preserves DWZ + FIDE as one human (same fideId, no fideId on DWZ row)", () => {
    // The realistic case: the DSB row has no fideId, only pkz. We can't merge
    // it with the FIDE row by fideId. The picker UI can still surface them as
    // separate rows — the user picks the matching pair manually. This test
    // documents that behavior so a future change doesn't silently start
    // collapsing humans on weaker keys (e.g. name+birthdate).
    const raw = [
      entry({ id: "1", fideId: "12345", pkz: null, rating: 2200, ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" } }),
      entry({ id: "2", fideId: null,    pkz: "AAA", rating: 1850, ratingList: { type: "DWZ",          validityPeriod: "2026-Q1" } }),
    ];

    const merged = mergeRawEntries(raw);

    expect(merged).toHaveLength(2);
    expect(merged[0].identityKey).toBe("fide:12345");
    expect(merged[1].identityKey).toBe("pkz:AAA");
  });

  test("merges DWZ + FIDE when fideId is present on both", () => {
    // DSB exports do populate fideId for FIDE-licensed players — those merge.
    const raw = [
      entry({ id: "1", fideId: "12345", pkz: "AAA", rating: 2200, ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" } }),
      entry({ id: "2", fideId: "12345", pkz: "AAA", rating: 1850, ratingList: { type: "DWZ",          validityPeriod: "2026-Q1" } }),
    ];

    const merged = mergeRawEntries(raw);

    expect(merged).toHaveLength(1);
    expect(merged[0].identityKey).toBe("fide:12345");
    expect(merged[0].ratings).toEqual({ FIDE_STANDARD: 2200, DWZ: 1850 });
  });

  test("two humans sharing the -0 placeholder nationalId stay separate", () => {
    const raw = [
      entry({ id: "1", fideId: null, pkz: null, nationalId: "70001-0", name: "Müller,Hans"  }),
      entry({ id: "2", fideId: null, pkz: null, nationalId: "70001-0", name: "Schmidt,Anna" }),
    ];

    const merged = mergeRawEntries(raw);

    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.identityKey)).toEqual(["eid:1", "eid:2"]);
  });

  test("display-field priority: FIDE-Standard name wins over DWZ name", () => {
    const raw = [
      entry({ id: "1", fideId: "12345", name: "Mueller,Hans",  ratingList: { type: "DWZ",          validityPeriod: null } }),
      entry({ id: "2", fideId: "12345", name: "Müller, Hans",   ratingList: { type: "FIDE_STANDARD", validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].name).toBe("Müller, Hans");
  });

  test("display-field fallback when the priority entry has null", () => {
    const raw = [
      entry({ id: "1", fideId: "12345", club: null,        ratingList: { type: "FIDE_STANDARD", validityPeriod: null } }),
      entry({ id: "2", fideId: "12345", club: "SV Altbach", ratingList: { type: "DWZ",          validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].club).toBe("SV Altbach");
  });

  test("picks the ACTIVE club when a human holds several DWZ memberships", () => {
    // A DSB player has one row per club, flagged A (active) or P (passive) in
    // the Status column. The passive row is listed FIRST here — selection must
    // not depend on row order; the active membership's club must win.
    const raw = [
      entry({ id: "1", pkz: "P123", club: "SV Passiv",        membershipActive: false, ratingList: { type: "DWZ", validityPeriod: null } }),
      entry({ id: "2", pkz: "P123", club: "SF Plochingen",    membershipActive: true,  ratingList: { type: "DWZ", validityPeriod: null } }),
      entry({ id: "3", pkz: "P123", club: "SV NochPassiver",  membershipActive: false, ratingList: { type: "DWZ", validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].club).toBe("SF Plochingen");
  });

  test("active DWZ club beats a FIDE row's club", () => {
    // Without active-awareness the FIDE_STANDARD row (higher list priority)
    // would dictate the club. The authoritative German playing club is the
    // active DSB membership, so it must take precedence.
    const raw = [
      entry({ id: "1", fideId: "999", pkz: "P9", club: "FIDE Team",      membershipActive: null,  ratingList: { type: "FIDE_STANDARD", validityPeriod: null } }),
      entry({ id: "2", fideId: "999", pkz: "P9", club: "SF Plochingen",  membershipActive: true,  ratingList: { type: "DWZ",           validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].club).toBe("SF Plochingen");
  });

  test("nationalId comes from the SAME row as the active club — never a passive membership's number", () => {
    // The stored nationalId is the per-club membership number ("<vkz>-<mgl>").
    // Picking club from the active row but nationalId from a passive row (via
    // generic list-type order = DB row order among DWZ rows) re-corrupts the
    // club on the next update-ratings run, which matches by nationalId.
    const raw = [
      entry({ id: "1", pkz: "P123", nationalId: "A0001-11", club: "SV Passiv",     membershipActive: false, ratingList: { type: "DWZ", validityPeriod: null } }),
      entry({ id: "2", pkz: "P123", nationalId: "C0327-45", club: "SF Plochingen", membershipActive: true,  ratingList: { type: "DWZ", validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].club).toBe("SF Plochingen");
    expect(merged[0].nationalId).toBe("C0327-45");
  });

  test("nationalId falls back to generic picking when no membership is flagged active", () => {
    const raw = [
      entry({ id: "1", pkz: "P1", nationalId: "A0001-11", club: "SV Alt", membershipActive: null, ratingList: { type: "DWZ", validityPeriod: null } }),
    ];
    expect(mergeRawEntries(raw)[0].nationalId).toBe("A0001-11");
  });

  test("falls back to list-type order when no membership is flagged active", () => {
    // Pre-migration / FIDE-only data carries membershipActive = null. Behaviour
    // must be unchanged: FIDE Standard club wins, else first non-null.
    const raw = [
      entry({ id: "1", fideId: "777", club: "FIDE Club", membershipActive: null, ratingList: { type: "FIDE_STANDARD", validityPeriod: null } }),
      entry({ id: "2", fideId: "777", club: "DWZ Club",  membershipActive: null, ratingList: { type: "DWZ",           validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].club).toBe("FIDE Club");
  });

  test("preserves input order across distinct humans", () => {
    const raw = [
      entry({ id: "1", fideId: "AAA", name: "Aaron" }),
      entry({ id: "2", fideId: "BBB", name: "Brigitte" }),
      entry({ id: "3", fideId: "CCC", name: "Cornelius" }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged.map((m) => m.name)).toEqual(["Aaron", "Brigitte", "Cornelius"]);
  });

  test("dedup within the same list takes the higher rating (defensive)", () => {
    // The unique indexes shouldn't allow two rows in the same list with the
    // same fideId, but if they slip through (corrupt import, manual SQL),
    // the merge picks the larger value rather than silently dropping one.
    const raw = [
      entry({ id: "1", fideId: "12345", rating: 1800, ratingList: { type: "FIDE_STANDARD", validityPeriod: null } }),
      entry({ id: "2", fideId: "12345", rating: 1900, ratingList: { type: "FIDE_STANDARD", validityPeriod: null } }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].ratings.FIDE_STANDARD).toBe(1900);
  });
});

describe("mergeRawEntries — German-umlaut handling (Köhlmann / Koehlmann)", () => {
  test("display name prefers the umlauted spelling when merged via fideId", () => {
    // Both rows share the same fideId, so Pass 1 collapses them. Display
    // name picker prefers Köhlmann (DSB, more diacritics) over Koehlmann (FIDE,
    // ASCII-folded).
    const raw = [
      entry({
        id: "1", fideId: "12345", name: "Koehlmann,Max",
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "12345", name: "Köhlmann,Max", pkz: "AAA",
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe("Köhlmann,Max");
  });

  test("Weiß wins over Weiss for the same human (ß folds to ss)", () => {
    const raw = [
      entry({
        id: "1", fideId: "99999", name: "Weiss,Sabine",
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "99999", name: "Weiß,Sabine", pkz: "BBB",
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].name).toBe("Weiß,Sabine");
  });

  test("name-fallback merges DSB Köhlmann + FIDE Koehlmann across providers when birthDate matches", () => {
    // The realistic cross-provider gap: DSB row has only pkz, FIDE row has
    // only fideId. Pass 1 keeps them separate (different identity keys).
    // Pass 2 sees they have matching normalized names + birthDates AND are
    // on different providers (NATIONAL vs FIDE) → fold into one row.
    // Surviving identity key is the FIDE one (cross-system canonical).
    const raw = [
      entry({
        id: "1", fideId: null, pkz: "AAA",
        name: "Köhlmann,Max", birthDate: "1990-05-15", rating: 1850,
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "12345", pkz: null,
        name: "Koehlmann,Max", birthDate: "1990-05-15", rating: 2200,
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].identityKey).toBe("fide:12345");
    expect(merged[0].name).toBe("Köhlmann,Max"); // German spelling preserved
    expect(merged[0].ratings).toEqual({ DWZ: 1850, FIDE_STANDARD: 2200 });
    expect(merged[0].fideId).toBe("12345");
    expect(merged[0].pkz).toBe("AAA"); // both IDs preserved on the merged row
  });

  test("name-fallback does NOT merge when birthDates differ", () => {
    // Different humans coincidentally sharing the same name but with
    // different birthdays. The name-only match is too weak — keep separate.
    const raw = [
      entry({
        id: "1", fideId: null, pkz: "AAA",
        name: "Köhlmann,Max", birthDate: "1990-05-15",
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "12345", pkz: null,
        name: "Koehlmann,Max", birthDate: "2005-08-22",
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(2);
  });

  test("name-fallback does NOT merge when either row has empty birthDate", () => {
    const raw = [
      entry({
        id: "1", fideId: null, pkz: "AAA",
        name: "Köhlmann,Max", birthDate: null,
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "12345", pkz: null,
        name: "Koehlmann,Max", birthDate: "1990-05-15",
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(2);
  });

  test("name-fallback does NOT merge two same-provider entries (two FIDE Müller,Hans)", () => {
    // Two distinct humans, both FIDE-licensed, both happen to be named
    // Müller,Hans and born on the same day. They MUST stay separate — same-
    // provider name+birthday collisions are the realistic source of false
    // merges, so the gate excludes them.
    const raw = [
      entry({
        id: "1", fideId: "AAAA", pkz: null,
        name: "Müller,Hans", birthDate: "1990-05-15",
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "BBBB", pkz: null,
        name: "Mueller,Hans", birthDate: "1990-05-15",
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(2);
  });

  test("name-fallback merges DSB 'Tran,Minh' + FIDE 'Tran, Minh' across providers", () => {
    // Pure comma-spacing difference: DSB writes no space after the comma,
    // FIDE writes one. After `normalizeGermanName` canonicalises both to
    // "tran,minh" the cross-provider name+birthDate fallback collapses
    // them. Identity is the FIDE one (cross-system canonical).
    const raw = [
      entry({
        id: "1", fideId: null, pkz: "TM-1",
        name: "Tran,Minh", birthDate: "1985-03-10", rating: 1900,
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "55555", pkz: null,
        name: "Tran, Minh", birthDate: "1985-03-10", rating: 2050,
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].identityKey).toBe("fide:55555");
    expect(merged[0].ratings).toEqual({ DWZ: 1900, FIDE_STANDARD: 2050 });
  });

  test("display name tiebreak: equal diacritics, national-side spelling wins", () => {
    // Two ASCII-only spellings ("Schmidt,Anna"): both score 0 diacritics.
    // Tiebreak prefers the NATIONAL-side entry (DSB preserves canonical
    // German spelling for the rare case where neither side has an umlaut).
    const raw = [
      entry({
        id: "1", fideId: "11111", name: "SCHMIDT,Anna", // FIDE: all-caps
        ratingList: { type: "FIDE_STANDARD", validityPeriod: null },
      }),
      entry({
        id: "2", fideId: "11111", name: "Schmidt,Anna", // DSB: proper case
        pkz: "ZZZ",
        ratingList: { type: "DWZ", validityPeriod: null },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged[0].name).toBe("Schmidt,Anna");
  });

  // dwzIndex propagation — the source of the "+276" preview bug was a Player
  // created from a rating-list entry without its DWZ index. The merge must
  // carry the index from the DWZ source so the picker can store it.
  test("carries dwzIndex from the DWZ source entry", () => {
    const raw = [
      entry({
        id: "1",
        fideId: "12345",
        rating: 2056,
        dwzIndex: null, // FIDE rows never have a DWZ index
        ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" },
      }),
      entry({
        id: "2",
        fideId: "12345",
        pkz: "ABC",
        rating: 2050,
        dwzIndex: 87, // the index lives on the DWZ row
        ratingList: { type: "DWZ", validityPeriod: "2026-01" },
      }),
    ];

    const merged = mergeRawEntries(raw);
    expect(merged).toHaveLength(1);
    expect(merged[0].dwzIndex).toBe(87);
  });

  test("dwzIndex is null when no DWZ source has one", () => {
    const raw = [
      entry({
        id: "1",
        fideId: "12345",
        rating: 2200,
        dwzIndex: null,
        ratingList: { type: "FIDE_STANDARD", validityPeriod: "2026-01" },
      }),
    ];
    const merged = mergeRawEntries(raw);
    expect(merged[0].dwzIndex).toBeNull();
  });

  test("DWZ-only entry carries its own index", () => {
    const raw = [
      entry({
        id: "1",
        pkz: "ABC",
        nationalId: "70001-1",
        rating: 1998,
        dwzIndex: 42,
        ratingList: { type: "DWZ", validityPeriod: "2026-01" },
      }),
    ];
    const merged = mergeRawEntries(raw);
    expect(merged[0].dwzIndex).toBe(42);
  });
});

describe("sortMergedEntries — display order ignores comma-spacing + umlaut spelling", () => {
  function merged(overrides: Partial<MergedSearchEntry>): MergedSearchEntry {
    return {
      identityKey: "eid:default",
      name: "Müller,Hans",
      title: null,
      fideId: null,
      nationalId: null,
      pkz: null,
      birthDate: null,
      federation: null,
      sex: null,
      club: null,
      kFactor: null,
      dwzIndex: null,
      ratings: {},
      sources: [],
      ...overrides,
    };
  }

  test("orders by surname then first name regardless of comma spacing", () => {
    // The reported "Pokorny" bug: DSB writes "Pokorny,X" (no space), FIDE
    // writes "Pokorny, Y" (space). A raw-string sort puts the space (0x20)
    // before any letter, so every FIDE entry jumps ahead of every DSB one —
    // e.g. "Pokorny, Zoe" lands before "Pokorny,Bernd". After normalization
    // the order must be purely alphabetical by first name.
    const input = [
      merged({ identityKey: "a", name: "Pokorny, Zoe" }), // FIDE, space
      merged({ identityKey: "b", name: "Pokorny,Bernd" }), // DSB, no space
      merged({ identityKey: "c", name: "Pokorny, Andreas" }), // FIDE, space
      merged({ identityKey: "d", name: "Pokorny,Mihai" }), // DSB, no space
    ];

    const sorted = sortMergedEntries(input);
    expect(sorted.map((m) => m.name)).toEqual([
      "Pokorny, Andreas",
      "Pokorny,Bernd",
      "Pokorny,Mihai",
      "Pokorny, Zoe",
    ]);
  });

  test("folds umlaut vs ASCII spelling to the same sort position", () => {
    // "Müller" and "Mueller" must sit together, not split by the raw 'ü'
    // codepoint sorting after 'z'.
    const input = [
      merged({ identityKey: "a", name: "Mueller,Otto" }),
      merged({ identityKey: "b", name: "Mueller,Anna" }),
      merged({ identityKey: "c", name: "Müller,Bernd" }),
    ];

    const sorted = sortMergedEntries(input);
    expect(sorted.map((m) => m.name)).toEqual([
      "Mueller,Anna",
      "Müller,Bernd",
      "Mueller,Otto",
    ]);
  });

  test("is deterministic for identical normalized names (tiebreak on identityKey)", () => {
    const input = [
      merged({ identityKey: "fide:2", name: "Tran, Minh" }),
      merged({ identityKey: "fide:1", name: "Tran,Minh" }),
    ];

    const sorted = sortMergedEntries(input);
    expect(sorted.map((m) => m.identityKey)).toEqual(["fide:1", "fide:2"]);
  });

  test("does not mutate the input array", () => {
    const input = [
      merged({ identityKey: "a", name: "Zander,Eva" }),
      merged({ identityKey: "b", name: "Albers,Tom" }),
    ];
    const before = input.map((m) => m.identityKey);
    sortMergedEntries(input);
    expect(input.map((m) => m.identityKey)).toEqual(before);
  });

  test("empty input returns empty array", () => {
    expect(sortMergedEntries([])).toEqual([]);
  });
});
