/**
 * The arbiter types into the player lookup and picks a rating list: query
 * parsing, the name variants that reach the database, the DWZ-only lookup,
 * which lists the "Update ratings" dropdown offers, and the FIDE flavour
 * fallback. Expected values come from the documented contracts
 * (MIN_SEARCH_TERM = 2, limit 1..400, offset ≥ 0, "*" = contains).
 */
vi.mock("@/lib/db", () => ({
  db: {
    ratingList: { findFirst: vi.fn() },
    ratingListEntry: { findMany: vi.fn(), count: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { parseSearchParams, isTermLongEnough, isValidType, searchRatingEntries } from "../search-query";
import { searchDwzLocal } from "../dwz-search";
import { filterListsByType } from "../filter-by-type";
import { fideFallbackOrder, fideRatingTypeForTimeControl } from "../fide-fallback";
import { matchFieldForRatingListType, buildUpdateRatingsToastDescription } from "../update-ratings-toast";
import { isSyncEnabled } from "../sync-gate";
import { decodeXmlEntities } from "../fide-parser";
import { parseVerbaende, parseVereineOrg, resolveOrgHierarchy } from "../verband-parser";
import { clubKeyFor, slugifyClub } from "@/lib/clubs/club-key";

const findMany = vi.mocked(db.ratingListEntry.findMany);
const count = vi.mocked(db.ratingListEntry.count);
const findFirst = vi.mocked(db.ratingList.findFirst);

beforeEach(() => {
  vi.clearAllMocks();
  findMany.mockResolvedValue([] as never);
  count.mockResolvedValue(0 as never);
});

describe("parseSearchParams — whatever the URL says", () => {
  const p = (qs: string) => parseSearchParams(new URLSearchParams(qs));
  it.each([
    ["limit=0", 1],
    ["limit=-5", 1],
    ["limit=401", 400],
    ["limit=400", 400],
    ["limit=abc", 50],
    ["limit=12abc", 12],
    ["", 50],
  ])("%j → limit %i", (qs, limit) => {
    expect(p(qs).limit).toBe(limit);
  });

  it.each([
    ["offset=-1", 0],
    ["offset=x", 0],
    ["offset=100", 100],
  ])("%j → offset %i", (qs, offset) => {
    expect(p(qs).offset).toBe(offset);
  });

  it("an encoded umlaut query arrives as the letter", () => {
    expect(p("q=M%C3%BCller").q).toBe("Müller");
  });

  it("one letter plus spaces is still too short", () => {
    expect(isTermLongEnough(p("q=%20M%20"))).toBe(false);
  });

  it("'*' alone is two characters long only with a letter after it", () => {
    expect(isTermLongEnough(p("q=*M"))).toBe(true);
  });

  it("a lowercase type is not a valid list type", () => {
    expect(isValidType("dwz")).toBe(false);
    expect(isValidType("DWZ")).toBe(true);
  });
});

describe("searchRatingEntries — what reaches the database", () => {
  type Where = { OR?: Array<Record<string, unknown>>; club?: unknown };
  async function whereFor(q: string, club = ""): Promise<Where> {
    await searchRatingEntries({ q, club, type: null, limit: 10, offset: 0 });
    return (findMany.mock.calls[0]![0] as { where: Where }).where;
  }
  const names = (w: Where) =>
    (w.OR ?? []).filter((c) => "name" in c).map((c) => (c.name as { startsWith?: string; contains?: string }));

  it("an all-caps ASCII surname also asks for the umlaut spelling (regression)", async () => {
    const w = await whereFor("MUELLER");
    expect(names(w).map((n) => n.startsWith)).toContain("MÜLLER");
  });

  it("a FIDE id typed in matches the fideId and nationalId columns exactly", async () => {
    const w = await whereFor("4100018");
    expect(w.OR).toContainEqual({ fideId: "4100018" });
    expect(w.OR).toContainEqual({ nationalId: "4100018" });
  });

  it("the '*' wildcard is not part of the id match", async () => {
    const w = await whereFor("*4100018");
    expect(w.OR).toContainEqual({ fideId: "4100018" });
    expect(names(w).every((n) => n.contains !== undefined)).toBe(true);
  });

  it("'*' followed only by spaces searches no name at all (club filter only)", async () => {
    const w = await whereFor("* ", "Plochingen");
    expect(w.OR).toBeUndefined();
    expect(w.club).toEqual({ contains: "Plochingen", mode: "insensitive" });
  });

  it("a one-letter club is ignored rather than matching every club with an 'e'", async () => {
    const w = await whereFor("Müller", "e");
    expect(w.club).toBeUndefined();
  });

  it("an empty result is an empty page, not more", async () => {
    const r = await searchRatingEntries({ q: "Zz", club: "", type: null, limit: 10, offset: 0 });
    expect(r).toEqual({ entries: [], hasMore: false });
  });
});

describe("searchDwzLocal — the DWZ-only lookup (registration, quick add)", () => {
  function row(o: Record<string, unknown>) {
    return {
      id: "r", name: "Muster,Max", rating: 1500, fideId: null, nationalId: null, birthDate: null,
      federation: null, sex: null, club: null, pkz: null, dwzIndex: null, membershipActive: null, ...o,
    };
  }

  it("no complete DWZ list imported → null (the UI says so)", async () => {
    findFirst.mockResolvedValue(null as never);
    expect(await searchDwzLocal("Mu", { limit: 10, offset: 0 })).toBeNull();
  });

  it("only the wildcard and no club → nothing searched", async () => {
    findFirst.mockResolvedValue({ id: "L" } as never);
    expect(await searchDwzLocal("*", { limit: 10, offset: 0 })).toEqual({ players: [], total: 0 });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("one person, passive club row first, active second → one hit with the active club", async () => {
    findFirst.mockResolvedValue({ id: "L" } as never);
    findMany.mockResolvedValue([
      row({ id: "1", pkz: "77", club: "SV Esslingen", nationalId: "C0327-5", membershipActive: false }),
      row({ id: "2", pkz: "77", club: "SF Plochingen", nationalId: "C0317-14", membershipActive: true }),
    ] as never);
    count.mockResolvedValue(2 as never);
    const r = await searchDwzLocal("Muster", { limit: 10, offset: 0 });
    expect(r!.players.map((p) => [p.club, p.nationalId])).toEqual([["SF Plochingen", "C0317-14"]]);
    expect(r!.total).toBe(2);
  });

  it("two different persons with one name (no pkz) are both offered", async () => {
    findFirst.mockResolvedValue({ id: "L" } as never);
    findMany.mockResolvedValue([row({ id: "1" }), row({ id: "2" })] as never);
    const r = await searchDwzLocal("Muster", { limit: 10, offset: 0 });
    expect(r!.players).toHaveLength(2);
  });

  it("an entry without a club shows an empty club, not null", async () => {
    findFirst.mockResolvedValue({ id: "L" } as never);
    findMany.mockResolvedValue([row({ club: null })] as never);
    const r = await searchDwzLocal("Mu", { limit: 10, offset: 0 });
    expect(r!.players[0].club).toBe("");
  });

  it("the search term also matches a pkz typed in", async () => {
    findFirst.mockResolvedValue({ id: "L" } as never);
    await searchDwzLocal("10077", { limit: 10, offset: 0 });
    const where = (findMany.mock.calls[0]![0] as { where: { OR: unknown[] } }).where;
    expect(where.OR).toContainEqual({ pkz: "10077" });
  });
});

describe("which lists the arbiter is offered for a tournament", () => {
  const lists = [
    { id: "s", type: "FIDE_STANDARD" },
    { id: "r", type: "FIDE_RAPID" },
    { id: "b", type: "FIDE_BLITZ" },
    { id: "d", type: "DWZ" },
    { id: "n", type: "NATIONAL" },
  ];
  it("a rapid tournament: Rapid + DWZ + national, not Standard/Blitz", () => {
    expect(filterListsByType(lists, "FIDE_RAPID", false).map((l) => l.id)).toEqual(["r", "d", "n"]);
  });
  it("an unknown rating type matches no FIDE list, the national lists stay", () => {
    expect(filterListsByType(lists, "FIDE_CHESS960", false).map((l) => l.id)).toEqual(["d", "n"]);
  });
  it("empty string rating type = no preference → everything", () => {
    expect(filterListsByType(lists, "", false)).toHaveLength(5);
  });
});

describe("FIDE flavour fallback and time control", () => {
  it.each([
    ["FIDE_RAPID", ["FIDE_RAPID", "FIDE_STANDARD", "FIDE_BLITZ"]],
    ["FIDE_BLITZ", ["FIDE_BLITZ", "FIDE_STANDARD", "FIDE_RAPID"]],
    ["FIDE_STANDARD", ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]],
    [null, ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]],
    ["DWZ", ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]],
  ])("preferred %j → %j (Standard always second at the latest)", (pref, order) => {
    expect(fideFallbackOrder(pref)).toEqual(order);
  });

  it.each([
    ["RAPID", "FIDE_RAPID"],
    ["BLITZ", "FIDE_BLITZ"],
    ["STANDARD", "FIDE_STANDARD"],
    ["rapid", "FIDE_STANDARD"],
    [undefined, "FIDE_STANDARD"],
  ])("time control %j → %s", (tc, flavour) => {
    expect(fideRatingTypeForTimeControl(tc)).toBe(flavour);
  });
});

describe("update-ratings toast: which id the list matches on, and what to explain", () => {
  it.each([
    ["DWZ", "nationalId"],
    ["NATIONAL", "nationalId"],
    ["FIDE_STANDARD", "fideId"],
    ["FIDE_BLITZ", "fideId"],
    [null, "fideId"],
  ])("%j list → %s", (type, field) => {
    expect(matchFieldForRatingListType(type)).toBe(field);
  });

  const messages = {
    unmatchedNote: (n: number) => `U${n}`,
    notFoundNote: (n: number) => `N${n}`,
    auditNote: () => "A",
  };
  it("mid-tournament with updates: all three notes, in that order", () => {
    expect(buildUpdateRatingsToastDescription({ unmatched: 2, notFoundInList: 1, updated: 3 }, { hasRounds: true, messages })).toBe("U2\nN1\nA");
  });
  it("mid-tournament but nothing written: no reassurance note", () => {
    expect(buildUpdateRatingsToastDescription({ unmatched: 0, notFoundInList: 0, updated: 0 }, { hasRounds: true, messages })).toBeUndefined();
  });
  it("before round 1: never the audit note", () => {
    expect(buildUpdateRatingsToastDescription({ unmatched: 0, notFoundInList: 4, updated: 9 }, { hasRounds: false, messages })).toBe("N4");
  });
});

describe("sync opt-out gate", () => {
  it.each([
    [undefined, true],
    ["", true],
    ["false", false],
    [" FALSE ", false],
    ["False\n", false],
    ["0", true],
    ["no", true],
    ["off", true],
  ])("%j → enabled %j", (v, enabled) => {
    expect(isSyncEnabled(v)).toBe(enabled);
  });
});

describe("decodeXmlEntities — what an XML parser decodes in text", () => {
  it.each([
    ["O&apos;Neill", "O'Neill"],
    ["A &amp; B", "A & B"],
    ["&lt;x&gt;", "<x>"],
    ["&quot;Q&quot;", '"Q"'],
    ["M&#252;ller", "Müller"],
    ["M&#xFC;ller", "Müller"],
    ["M&#XFC;ller", "M&#XFC;ller"], // XML 1.0 CharRef: lowercase x only
    ["&nbsp;", "&nbsp;"],
    ["&#0;", "&#0;"],
    ["&#x110000;", "&#x110000;"],
    ["AT&T", "AT&T"],
    ["&amp;amp;", "&amp;"],
  ])("%j → %j", (input, out) => {
    expect(decodeXmlEntities(input)).toBe(out);
  });
});

describe("DSB organisation tree — which Landesverband a club belongs to", () => {
  const verbaende = parseVerbaende(
    [
      "Verbandnummer,Landesverband,UebergeordneterVerband,Verbandname",
      "000,0,,Deutschland",
      "C00,C,000,Württemberg",
      "C03,C,C00,Bezirk Neckar-Fils",
      "200,2,000,Bayern",
      "210,2,200,Mittelfranken",
      "211,2,210,Mittelfranken-Mitte",
    ].join("\n"),
  );

  it("a club under a Kreis (Bayern, three levels) → LV 200, Bezirk 210", () => {
    const [club] = resolveOrgHierarchy(verbaende, [{ zps: "21101", parentCode: "211" }]);
    expect(club).toEqual({ zps: "21101", lvCode: "200", bezirkCode: "210" });
  });

  it("a club directly under the root (no LV) gets no LV and no Bezirk", () => {
    const [club] = resolveOrgHierarchy(verbaende, [{ zps: "00001", parentCode: "000" }]);
    expect(club).toEqual({ zps: "00001", lvCode: null, bezirkCode: null });
  });

  it("a club without a parent code gets nulls", () => {
    const rows = parseVereineOrg("ZPS,LV,Verband,Vereinsname\nC0317,C,,SF Plochingen\n");
    expect(resolveOrgHierarchy(verbaende, rows)).toEqual([{ zps: "C0317", lvCode: null, bezirkCode: null }]);
  });

  it("a quoted Verband name with a comma is one field", () => {
    const rows = parseVerbaende('h\nC05,C,C00,"Bezirk Ulm, Alb-Donau"\n');
    expect(rows[0]).toEqual({ code: "C05", lvCode: "C", parentCode: "C00", name: "Bezirk Ulm, Alb-Donau" });
  });
});

describe("club key — one club, whatever the spelling", () => {
  it("decomposed and precomposed umlauts give one club", () => {
    expect(clubKeyFor({ club: "SV Ödheim" })).toBe(clubKeyFor({ club: "SV Ödheim" }));
  });

  it("'SV Ödheim' and 'SV Oedheim' (FIDE fold) give one club", () => {
    expect(clubKeyFor({ club: "SV Ödheim" })).toBe(clubKeyFor({ club: "SV Oedheim" }));
  });

  it("a DSB row with a pkz groups by VKZ, so a renamed club stays one club", () => {
    expect(clubKeyFor({ pkz: "1", nationalId: "C0317-1", club: "SF Plochingen" })).toBe(
      clubKeyFor({ pkz: "2", nationalId: "C0317-9", club: "Schachfreunde Plochingen 1950" }),
    );
  });

  it("slug of 'Schachclub Weiß-Blau Höchst e.V.'", () => {
    expect(slugifyClub("Schachclub Weiß-Blau Höchst e.V.")).toBe("schachclub-weiss-blau-hoechst-e-v");
  });
});
