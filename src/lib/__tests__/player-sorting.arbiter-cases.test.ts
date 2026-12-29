import { describe, it, expect } from "vitest";
import {
  getSortKey,
  compareSortKeys,
  isSortedByRating,
  fideTitleRank,
  FIDE_TITLE_ORDER,
  DEFAULT_SORTING_DISPLAY,
  type PlayerSortInput,
} from "../player-sorting";
import { isResortBlockedAfterRoundOne } from "../resort-policy";
import { TOURNAMENT_TYPES } from "../tournament-types";

/**
 * The starting list as the arbiter sorts it before round 1 (FIDE C.04.2
 * "Initial order": rating desc → FIDE title → alphabetical), per sorting
 * display. Expected orders are worked by hand from that rule.
 */

const p = (name: string, nat: number, int = 0, title: string | null = null): PlayerSortInput => ({
  name,
  ratingNational: nat,
  ratingInternational: int,
  title,
});

function sortBy(display: string, players: PlayerSortInput[]): string[] {
  const key = getSortKey(display);
  return [...players].sort((a, b) => compareSortKeys(key(a), key(b))).map((x) => x.name);
}

const ranked = (players: PlayerSortInput[]) => players.map((x, i) => ({ ...x, startingRank: i + 1 }));

describe("FIDE title precedence at equal rating", () => {
  it("full title ladder GM > IM > WGM > FM > WIM > CM > WFM > WCM > untitled", () => {
    const names = [...FIDE_TITLE_ORDER, null].map((t) => p(t ?? "none", 2300, 0, t));
    expect(sortBy("NATIONAL_RATING", [...names].reverse())).toEqual([...FIDE_TITLE_ORDER, "none"]);
  });

  it.each([
    ["gm", 0],
    [" GM ", 0],
    ["Wgm", 2],
    ["wcm", 7],
    ["IA", 8],
    ["FA", 8],
    ["NM", 8],
    ["", 8],
    [null, 8],
    [undefined, 8],
    ["GMX", 8],
  ])("title %j has rank %i", (title, rank) => {
    expect(fideTitleRank(title as string | null | undefined)).toBe(rank);
  });

  it("an arbiter title (IA) is untitled for seeding: sorted alphabetically with the untitled", () => {
    expect(sortBy("NATIONAL_RATING", [p("Zeta", 2000, 0, null), p("Alpha", 2000, 0, "IA")])).toEqual(["Alpha", "Zeta"]);
  });

  it("rating beats title: a 2401 untitled player above a 2400 GM", () => {
    expect(sortBy("NATIONAL_RATING", [p("GM", 2400, 0, "GM"), p("Plain", 2401)])).toEqual(["Plain", "GM"]);
  });

  it("title beats name: WCM Zander before untitled Adams at equal rating", () => {
    expect(sortBy("NATIONAL_RATING", [p("Adams", 1900), p("Zander", 1900, 0, "WCM")])).toEqual(["Zander", "Adams"]);
  });
});

describe("unrated players", () => {
  it("unrated (0) players go to the bottom, alphabetically among themselves", () => {
    expect(sortBy("NATIONAL_RATING", [p("Cora", 0), p("Bert", 1200), p("Anna", 0), p("Dirk", 800)])).toEqual([
      "Bert",
      "Dirk",
      "Anna",
      "Cora",
    ]);
  });

  it("an unrated GM still sorts above unrated untitled players", () => {
    expect(sortBy("NATIONAL_RATING", [p("Anna", 0), p("Gary", 0, 0, "GM")])).toEqual(["Gary", "Anna"]);
  });

  it("everybody unrated: order is title then name", () => {
    expect(sortBy("NAT_THEN_INT_RATING", [p("B", 0), p("A", 0), p("C", 0, 0, "FM")])).toEqual(["C", "A", "B"]);
  });
});

describe("sorting display: which rating counts", () => {
  const dwzOnly = p("DwzOnly", 1800, 0);
  const eloOnly = p("EloOnly", 0, 1800);
  const both = p("Both", 1700, 1900);

  it("NAT_THEN_INT: an Elo-only player counts with the Elo (not as unrated)", () => {
    expect(sortBy("NAT_THEN_INT_RATING", [p("Low", 1500), eloOnly])).toEqual(["EloOnly", "Low"]);
  });

  it("NAT_THEN_INT: DWZ 1800 vs Elo-only 1800: equal, the higher Elo breaks the tie", () => {
    expect(sortBy("NAT_THEN_INT_RATING", [dwzOnly, eloOnly])).toEqual(["EloOnly", "DwzOnly"]);
  });

  it("NAT_THEN_INT: a player with both ratings counts with the DWZ", () => {
    expect(sortBy("NAT_THEN_INT_RATING", [both, dwzOnly])).toEqual(["DwzOnly", "Both"]);
  });

  it("INT_THEN_NAT: a player with both ratings counts with the Elo", () => {
    expect(sortBy("INT_THEN_NAT_RATING", [both, dwzOnly])).toEqual(["Both", "DwzOnly"]);
  });

  it("INT_THEN_NAT: a strong DWZ-only player is not seeded below every Elo holder", () => {
    expect(sortBy("INT_THEN_NAT_RATING", [p("Weak", 0, 1300), p("Strong", 2100, 0)])).toEqual(["Strong", "Weak"]);
  });

  it("INTERNATIONAL_RATING_ONLY: a DWZ-only player is unrated", () => {
    expect(sortBy("INTERNATIONAL_RATING_ONLY", [dwzOnly, p("Low", 0, 1000)])).toEqual(["Low", "DwzOnly"]);
  });

  it("NATIONAL_RATING_ONLY: an Elo-only player is unrated", () => {
    expect(sortBy("NATIONAL_RATING_ONLY", [eloOnly, p("Low", 900, 0)])).toEqual(["Low", "EloOnly"]);
  });

  it("RATING_MAX: the higher of the two counts", () => {
    expect(sortBy("RATING_MAX", [p("A", 2000, 1500), p("B", 1600, 2100)])).toEqual(["B", "A"]);
  });

  it("an unknown display falls back to the default (NAT_THEN_INT)", () => {
    const players = [both, dwzOnly, eloOnly, p("Low", 1000)];
    expect(sortBy("WHATEVER", players)).toEqual(sortBy(DEFAULT_SORTING_DISPLAY, players));
    expect(DEFAULT_SORTING_DISPLAY).toBe("NAT_THEN_INT_RATING");
  });
});

describe("compareSortKeys", () => {
  it("equal keys compare 0", () => expect(compareSortKeys([-1, 8, "A"], [-1, 8, "A"])).toBe(0));
  it("a shorter prefix key sorts first", () => expect(compareSortKeys([-1, 8], [-1, 8, "A"])).toBeLessThan(0));
  it("numbers compare numerically, not as text (-1000 < -900)", () => expect(compareSortKeys([-1000], [-900])).toBeLessThan(0));
  it("is antisymmetric", () => {
    const a = [-2000, 0, "Bär"];
    const b = [-2000, 0, "Baer"];
    expect(Math.sign(compareSortKeys(a, b))).toBe(-Math.sign(compareSortKeys(b, a)));
  });
});

describe("isSortedByRating: the 'starting list is not sorted' warning", () => {
  it("empty list and single player are sorted", () => {
    expect(isSortedByRating([], "NATIONAL_RATING")).toBe(true);
    expect(isSortedByRating(ranked([p("A", 0)]), "NATIONAL_RATING")).toBe(true);
  });

  it("reads the list by starting rank, not by array order", () => {
    const list = [
      { ...p("Low", 1000), startingRank: 2 },
      { ...p("High", 2000), startingRank: 1 },
    ];
    expect(isSortedByRating(list, "NATIONAL_RATING")).toBe(true);
  });

  it("two identical players (same name and rating) in either order are sorted", () => {
    expect(isSortedByRating(ranked([p("Twin", 1500), p("Twin", 1500)]), "NATIONAL_RATING")).toBe(true);
  });

  it("equal ratings out of title order are flagged", () => {
    expect(isSortedByRating(ranked([p("A", 2200), p("B", 2200, 0, "IM")]), "NATIONAL_RATING")).toBe(false);
  });

  it("equal ratings and titles out of name order are flagged", () => {
    expect(isSortedByRating(ranked([p("Bauer", 1700), p("Adler", 1700)]), "NATIONAL_RATING")).toBe(false);
  });

  it("an unrated player above a rated one is flagged", () => {
    expect(isSortedByRating(ranked([p("New", 0), p("Old", 1100)]), "NATIONAL_RATING")).toBe(false);
  });

  it("whether a list is sorted depends on the display", () => {
    const list = ranked([p("Both", 1700, 1900), p("DwzOnly", 1800, 0)]);
    expect(isSortedByRating(list, "INT_THEN_NAT_RATING")).toBe(true);
    expect(isSortedByRating(list, "NAT_THEN_INT_RATING")).toBe(false);
  });

  it("a list produced by the sort key is always recognised as sorted (seeded field with umlauts, particles, non-Latin names)", () => {
    const names = ["Müller", "Mueller", "von Bülow", "de Vries", "Øster", "Ångström", "Иванов", "李", "O'Neil", "Zander", "zander", "Çelik"];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const field = Array.from({ length: 80 }, (_, i) =>
      p(
        `${names[i % names.length]}${i % 3 === 0 ? "" : " " + i}`,
        rnd() < 0.2 ? 0 : 1000 + Math.floor(rnd() * 10) * 100,
        rnd() < 0.5 ? 0 : 1000 + Math.floor(rnd() * 10) * 100,
        rnd() < 0.2 ? FIDE_TITLE_ORDER[Math.floor(rnd() * 8)] : null,
      ),
    );
    for (const display of ["NAT_THEN_INT_RATING", "INT_THEN_NAT_RATING", "RATING_MAX", "NATIONAL_RATING", "INTERNATIONAL_RATING"]) {
      const key = getSortKey(display);
      const sorted = [...field].sort((a, b) => compareSortKeys(key(a), key(b)));
      expect(isSortedByRating(ranked(sorted), display)).toBe(true);
    }
  });
});

describe("resort after round 1: allowed only for Swiss systems", () => {
  it.each([
    ["SWISS", false],
    ["SWISS_TEAM", false],
    ["ROUND_ROBIN", true],
    ["RR_TEAM", true],
    ["WAM", true],
    ["KNOCKOUT", true],
    ["KNOCKOUT_TEAM", true],
  ])("%s → blocked=%s", (type, blocked) => {
    expect(isResortBlockedAfterRoundOne(type)).toBe(blocked);
  });

  it("an unknown or mis-cased type is blocked (fail-safe)", () => {
    expect(isResortBlockedAfterRoundOne("swiss")).toBe(true);
    expect(isResortBlockedAfterRoundOne("")).toBe(true);
    expect(isResortBlockedAfterRoundOne("SCHEVENINGEN")).toBe(true);
  });

  it("every TournamentType has a decision and exactly two allow a resort", () => {
    expect(TOURNAMENT_TYPES.filter((t) => !isResortBlockedAfterRoundOne(t)).sort()).toEqual(["SWISS", "SWISS_TEAM"]);
  });
});
