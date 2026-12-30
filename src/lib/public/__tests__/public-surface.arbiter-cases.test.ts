/**
 * What an arbiter's tournament shows to the public: the tab row for every
 * tournament type, the FIDE / DSB header flavour, the visibility filter, the
 * check-in QR signature, the arbiter-name identity key and the audit diff.
 */
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
import { getPublicTabPaths, getPublicTabs, type PublicTabsInput } from "../public-tabs";
import { fideFlavor, ratingPreviewLabelKey } from "../fide-flavor";
import { PUBLISHED_TOURNAMENT_WHERE, publishedSqlFragment } from "../published-filter";
import { generateCheckInSignature, generateCheckInUrl, verifyCheckInSignature } from "@/lib/qr";
import { normalizeArbiterName } from "@/lib/arbiter/normalize";
import { isFuzzyAliasCandidate } from "@/lib/arbiter/aggregate";
import { diffArrays, pickChanged } from "@/lib/audit/diff";

const TYPES = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const KO = new Set(["KNOCKOUT", "KNOCKOUT_TEAM"]);
const plain = (type: string, over: Partial<PublicTabsInput> = {}): PublicTabsInput => ({
  type,
  registrationOpen: false,
  hasBroadcastGames: false,
  hasPhotos: false,
  ...over,
});
const keys = (input: PublicTabsInput) => getPublicTabs(input).map((t) => t.key);

describe("public tab row per tournament type", () => {
  it.each(TYPES)("%s: crosstable xor bracket", (type) => {
    const k = keys(plain(type));
    expect(k.includes("bracket")).toBe(KO.has(type));
    expect(k.includes("crosstable")).toBe(!KO.has(type));
  });

  it.each(TYPES)("%s: pairings, players, activity, portal always present; standings (a knockout: the bracket) first, portal last", (type) => {
    const k = keys(plain(type));
    expect(k[0]).toBe(KO.has(type) ? "bracket" : "standings");
    expect(k.includes("standings")).toBe(!KO.has(type));
    expect(k[k.length - 1]).toBe("portal");
    for (const key of ["pairings", "players", "activity"] as const) expect(k).toContain(key);
  });

  it.each(TYPES.filter((t) => !KO.has(t)))("%s with an appended knockout stage: crosstable AND bracket, bracket right after", (type) => {
    const k = keys(plain(type, { hasKnockoutStage: true }));
    expect(k.indexOf("bracket")).toBe(k.indexOf("crosstable") + 1);
  });

  it.each(["KNOCKOUT", "KNOCKOUT_TEAM"])("%s with hasKnockoutStage: still a single bracket tab", (type) => {
    expect(keys(plain(type, { hasKnockoutStage: true })).filter((k) => k === "bracket")).toHaveLength(1);
  });

  it("everything on: the full order", () => {
    expect(
      keys(plain("SWISS", { registrationOpen: true, hasBroadcastGames: true, hasPhotos: true, hasDescription: true })),
    ).toEqual(["description", "standings", "pairings", "games", "crosstable", "players", "upsets", "photos", "activity", "register", "portal"]);
  });

  it("no tab key appears twice in any combination", () => {
    for (const type of TYPES) {
      for (let mask = 0; mask < 32; mask++) {
        const k = keys(
          plain(type, {
            registrationOpen: !!(mask & 1),
            hasBroadcastGames: !!(mask & 2),
            hasPhotos: !!(mask & 4),
            hasDescription: !!(mask & 8),
            hasKnockoutStage: !!(mask & 16),
          }),
        );
        expect(new Set(k).size).toBe(k.length);
      }
    }
  });

  it("an unknown type string falls back to the score-type tabs (crosstable)", () => {
    expect(keys(plain("LEGACY"))).toContain("crosstable");
  });

  it("tab paths drop the description query view but keep the overview", () => {
    expect(getPublicTabPaths(plain("SWISS", { hasDescription: true }))).toEqual([
      "",
      "/pairings",
      "/crosstable",
      "/players",
      "/upsets",
      "/activity",
      "/portal",
    ]);
  });
});

describe("FIDE flavour of the headers", () => {
  it.each([
    [{ ratedFide: true, fideRatingType: "FIDE_STANDARD" }, "FIDE_STANDARD", "ratingPreview"],
    [{ ratedFide: true, fideRatingType: "FIDE_RAPID" }, "FIDE_RAPID", "ratingPreview"],
    [{ ratedFide: true, fideRatingType: "FIDE_BLITZ" }, "FIDE_BLITZ", "ratingPreview"],
    [{ ratedFide: true, fideRatingType: null }, "NONE", "dwzPreview"],
    [{ ratedFide: true, fideRatingType: "DWZ" }, "NONE", "dwzPreview"],
    [{ ratedFide: false, fideRatingType: "FIDE_STANDARD" }, "NONE", "dwzPreview"],
    [{ ratedFide: false, fideRatingType: undefined }, "NONE", "dwzPreview"],
  ] as const)("%j → %s / %s", (input, flavor, key) => {
    const f = fideFlavor(input);
    expect(f).toBe(flavor);
    expect(ratingPreviewLabelKey(f)).toBe(key);
  });
});

describe("unpublished tournaments stay private", () => {
  it("the Prisma filter needs PUBLISHED and no test copy", () => {
    expect(PUBLISHED_TOURNAMENT_WHERE).toEqual({ visibility: "PUBLISHED", isTestCopy: false });
  });

  it("the SQL fragment quotes the alias it is given", () => {
    expect(publishedSqlFragment("t")).toBe(`("t"."visibility" = 'PUBLISHED' AND "t"."isTestCopy" = false)`);
  });
});

describe("check-in QR signature", () => {
  const sig = generateCheckInSignature("player1", "tourn1");

  it("the signature is 64 lowercase hex digits", () => {
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
  });

  it("an upper-cased signature (a scanner app) is still accepted", () => {
    expect(verifyCheckInSignature("player1", "tourn1", sig.toUpperCase())).toBe(true);
  });

  it.each([
    ["one extra hex digit", () => sig + "0"],
    ["trailing garbage", () => sig + "zz"],
    ["a trailing blank", () => sig + " "],
    ["63 digits", () => sig.slice(0, 63)],
  ])("a signature with %s is refused", (_label, make) => {
    expect(verifyCheckInSignature("player1", "tourn1", make())).toBe(false);
  });

  it("the signature of one player does not check another player into the same tournament", () => {
    expect(verifyCheckInSignature("player2", "tourn1", sig)).toBe(false);
  });

  it("the check-in URL carries the slug, the player and a signature that verifies", () => {
    const url = new URL(generateCheckInUrl("https://op.example", "open-2026", "player1", "tourn1"));
    expect(url.pathname).toBe("/api/public/tournaments/open-2026/check-in/qr-scan");
    expect(url.searchParams.get("playerId")).toBe("player1");
    expect(verifyCheckInSignature("player1", "tourn1", url.searchParams.get("sig")!)).toBe(true);
  });
});

describe("arbiter name identity", () => {
  it.each([
    ["IA Dr. Hans Müller", "hans-mueller"],
    ["  FA   Jörg  Schäfer ", "joerg-schaefer"],
    ["GM", "gm"],
    ["Dr.", "dr"],
    ["IM WIM CM Anna", "anna"],
    ["ia  na  fa Ole", "ole"],
    ["Müller, Hans", "mueller-hans"],
    ["O'Brien", "o-brien"],
  ])("normalizeArbiterName(%j) = %j", (raw, expected) => {
    expect(normalizeArbiterName(raw)).toBe(expected);
  });

  it("an arbiter written with and without title is one identity", () => {
    expect(normalizeArbiterName("IA Hans Müller")).toBe(normalizeArbiterName("Hans Mueller"));
  });

  it("'Groß' and 'Gross' are one identity (D5.8)", () => {
    expect(normalizeArbiterName("Groß")).toBe(normalizeArbiterName("Gross"));
  });

  it("fuzzy candidate: a shared surname token of 3+ letters", () => {
    expect(isFuzzyAliasCandidate("Hans Müller", "mueller-h")).toBe(true);
  });

  it("fuzzy candidate: two-letter tokens alone do not match", () => {
    expect(isFuzzyAliasCandidate("Li Na", "li-wu")).toBe(false);
  });

  it("fuzzy candidate: a name that normalises to nothing never matches", () => {
    expect(isFuzzyAliasCandidate("李娜", "li-na")).toBe(false);
    expect(isFuzzyAliasCandidate("Hans", "")).toBe(false);
  });

  it("fuzzy candidate: an exact key match counts even with short tokens", () => {
    expect(isFuzzyAliasCandidate("Li Na", "li-na")).toBe(true);
  });
});

describe("audit diff of an arbiter's edit", () => {
  it("a player's rating edited and the club cleared: only those keys, old values", () => {
    expect(pickChanged({ name: "A", rating: 1500, club: "SK" }, { name: "A", rating: 1550, club: null })).toEqual({
      rating: 1500,
      club: "SK",
    });
  });

  it("a key added by the edit is recorded as null on the before side", () => {
    expect(pickChanged({ name: "A" }, { name: "A", title: "FM" })).toEqual({ title: null });
  });

  it("a deleted row (no after) keeps the whole before", () => {
    expect(pickChanged({ a: 1, b: null }, null)).toEqual({ a: 1, b: null });
  });

  it("no before: nothing to record", () => {
    expect(pickChanged(undefined, { a: 1 })).toEqual({});
  });

  it("the same date as two Date objects is no change", () => {
    expect(pickChanged({ d: new Date("2026-01-01") }, { d: new Date("2026-01-01T00:00:00Z") })).toEqual({});
  });

  it("a date against its ISO string is a change (types differ)", () => {
    const d = new Date("2026-01-01");
    expect(pickChanged({ d }, { d: d.toISOString() })).toEqual({ d });
  });

  it("an array against an object with index keys is a change", () => {
    expect(pickChanged({ x: ["a"] }, { x: { 0: "a" } })).toEqual({ x: ["a"] });
  });

  it("diffArrays over a team lineup: board swap is two changes, a new reserve an add, a dropped one a removal", () => {
    const before = [
      { id: "p1", board: 1 },
      { id: "p2", board: 2 },
      { id: "p3", board: 3 },
    ];
    const after = [
      { id: "p1", board: 2 },
      { id: "p2", board: 1 },
      { id: "p4", board: 3 },
    ];
    const d = diffArrays(before, after, "id");
    expect(d.added).toEqual([{ id: "p4", board: 3 }]);
    expect(d.removed).toEqual([{ id: "p3", board: 3 }]);
    expect(d.changed).toEqual([
      { key: "p1", before: { board: 1 }, after: { board: 2 } },
      { key: "p2", before: { board: 2 }, after: { board: 1 } },
    ]);
  });

  it("diffArrays of two empty lists is empty", () => {
    expect(diffArrays([], [], "id" as never)).toEqual({ added: [], removed: [], changed: [] });
  });
});
