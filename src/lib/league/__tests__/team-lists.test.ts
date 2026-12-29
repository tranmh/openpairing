/**
 * The team lists of the SVW WTO (league WTO port, phase 2: § 12 (1), (3),
 * § 7, § 17 (2)). Cases ported from the reference branch's top-boards /
 * main-player tests, rewritten against the squad-entry model.
 */
import { describe, expect, it } from "vitest";
import {
  compareTeamRank,
  isYouthPlayer,
  leagueRating,
  newSquadViolations,
  seasonTeamIndex,
  squadListBlocks,
  squadListViolations,
  teamListOf,
  tooFewRegulars,
  topBoardsOutside,
  type SeasonTeam,
  type TeamListEntry,
} from "../team-lists";
import { WTO_SQUAD_RULES, type DivisionSquadRules } from "../squad-rules";

let seq = 0;
function entry(over: Partial<TeamListEntry> & { name: string }): TeamListEntry {
  seq++;
  return {
    id: `e${seq}`,
    leagueClubId: "A",
    rank: seq,
    teamNumber: 1,
    reserveTeamNumber: null,
    reserveRank: null,
    isGuest: false,
    status: "APPROVED",
    birthDate: null,
    fideId: null,
    nationalId: null,
    pkz: null,
    dwzIndex: null,
    email: null,
    ratingNational: 1500,
    ratingInternational: 0,
    ...over,
  };
}
function team(club: string, n: number, over: Partial<SeasonTeam> = {}): SeasonTeam {
  return {
    teamId: `${club}${n}`,
    name: `${club} ${n}`,
    leagueClubId: club,
    secondLeagueClubId: null,
    clubTeamNumber: n,
    tournamentId: `div${n}`,
    divisionName: `Division ${n}`,
    leagueLevel: n,
    boardCount: 8,
    rules: WTO_SQUAD_RULES,
    ...over,
  };
}
const rules = (over: Partial<DivisionSquadRules>): DivisionSquadRules => ({ ...WTO_SQUAD_RULES, ...over });
const judge = (entries: TeamListEntry[], teams: SeasonTeam[], written: string[] = entries.map((e) => e.id)) =>
  squadListViolations({ entries, teams, seasonEndYear: 2027, clubIds: new Set(["A"]), entryIds: new Set(written) });
const codes = (v: { code: string }[]) => v.map((x) => x.code);

describe("leagueRating (§ 12 (1) Satz 3: DWZ vor ELO)", () => {
  it("DWZ, else Elo, else 0", () => {
    expect(leagueRating({ ratingNational: 1800, ratingInternational: 1900 })).toBe(1800);
    expect(leagueRating({ ratingNational: 0, ratingInternational: 1900 })).toBe(1900);
    expect(leagueRating({ ratingNational: 0, ratingInternational: 0 })).toBe(0);
  });
});

describe("teamListOf (§ 12 (1) Satz 2: regulars, then reserves)", () => {
  it("regulars in club-rank order, then reserves by reserve place; rejected entries are not on it", () => {
    const r2 = entry({ name: "R2", teamNumber: 2, reserveTeamNumber: 1, reserveRank: 2 });
    const a = entry({ name: "A", rank: 5 });
    const b = entry({ name: "B", rank: 3 });
    const r1 = entry({ name: "R1", teamNumber: 3, reserveTeamNumber: 1, reserveRank: 1 });
    const x = entry({ name: "X", status: "REJECTED" });
    expect(teamListOf([r2, a, b, r1, x], { leagueClubId: "A", number: 1 }).map((e) => e.name)).toEqual(["B", "A", "R1", "R2"]);
    expect(teamListOf([x], { leagueClubId: "A", number: 1 }, { includeRejected: true })).toHaveLength(1);
  });
});

describe("topBoardsOutside (§ 12 (1) Satz 3: 2 of the 5 strongest)", () => {
  const p = (name: string, dwz: number, elo = 0) => ({ name, ratingNational: dwz, ratingInternational: elo });
  it("off while the count is null", () => {
    expect(topBoardsOutside([p("F", 1000), p("A", 2100), p("B", 2000), p("C", 1900), p("D", 1800), p("E", 1700)], null, 5)).toEqual([]);
  });
  it("the 5th strongest on place 2 complies, the 6th does not", () => {
    expect(topBoardsOutside([p("A", 2100), p("E", 1700), p("B", 2000), p("C", 1900), p("D", 1800), p("F", 1600)], 2, 5)).toEqual([]);
    expect(topBoardsOutside([p("A", 2100), p("F", 1600), p("B", 2000), p("C", 1900), p("D", 1800), p("E", 1700)], 2, 5)).toEqual(["F"]);
  });
  it("a tie at the pool's boundary counts as inside; the Elo stands in for a missing DWZ", () => {
    expect(topBoardsOutside([p("X", 1700), p("A", 2100), p("B", 2000), p("C", 1900), p("D", 1800), p("E", 1700)], 2, 5)).toEqual([]);
    expect(topBoardsOutside([p("E", 0, 2300), p("A", 2000), p("B", 1900), p("C", 1800), p("D", 1700), p("F", 1600)], 2, 5)).toEqual([]);
  });
  it("a list no longer than the pool: everyone is inside", () => {
    expect(topBoardsOutside([p("A", 1000), p("B", 1100), p("C", 2000)], 2, 5)).toEqual([]);
  });
});

describe("SQUAD_LIST_TOO_LONG (§ 12 (1) Satz 2: bis zu 16 Spieler; Satz 5: 17 / 18 for youth)", () => {
  const sixteen = () => Array.from({ length: 16 }, (_, i) => entry({ name: `P${i}`, teamNumber: i < 8 ? 1 : 2, reserveTeamNumber: i < 8 ? null : 1, reserveRank: i < 8 ? null : i }));
  it("16 on the list is fine, the 17th is too many", () => {
    const list = sixteen();
    expect(codes(judge(list, [team("A", 1), team("A", 2)]))).not.toContain("SQUAD_LIST_TOO_LONG");
    const more = [...list, entry({ name: "P17", teamNumber: 3, reserveTeamNumber: 1, reserveRank: 99 })];
    expect(judge(more, [team("A", 1), team("A", 2)]).find((v) => v.code === "SQUAD_LIST_TOO_LONG")).toMatchObject({ count: 17, limit: 16 });
  });
  it("youth reserves on 17 / 18 where the division has the extra places", () => {
    const youth = entry({ name: "Y", teamNumber: 3, reserveTeamNumber: 1, reserveRank: 99, birthDate: new Date("2010-05-01") });
    const adult = entry({ name: "Old", teamNumber: 3, reserveTeamNumber: 1, reserveRank: 99, birthDate: new Date("1980-05-01") });
    const teams = [team("A", 1, { rules: rules({ youthExtraPlaces: 2 }) }), team("A", 2)];
    expect(codes(judge([...sixteen(), youth], teams))).not.toContain("SQUAD_LIST_TOO_LONG");
    expect(codes(judge([...sixteen(), adult], teams))).toContain("SQUAD_LIST_TOO_LONG");
  });
  it("isYouthPlayer: under 20 on 1 January of the year the season ends", () => {
    expect(isYouthPlayer(new Date("2007-06-01"), 2027)).toBe(true);
    expect(isYouthPlayer(new Date("2007-01-01"), 2027)).toBe(false);
    expect(isYouthPlayer(null, 2027)).toBe(false);
  });
});

describe("SQUAD_TOO_MANY_TEAMS (§ 12 (3) Satz 1 / 2)", () => {
  it("regular of one team and reserve of another is two lists: allowed", () => {
    const e = entry({ name: "Max", teamNumber: 2, reserveTeamNumber: 1, reserveRank: 1 });
    expect(codes(judge([e], [team("A", 1), team("A", 2)]))).not.toContain("SQUAD_TOO_MANY_TEAMS");
  });
  it("the same person on a second club's list as a regular: two regular teams", () => {
    const here = entry({ name: "Max Muster", fideId: "123", teamNumber: 1 });
    const there = entry({ name: "Max Muster", fideId: "123", leagueClubId: "B", teamNumber: 1 });
    const v = judge([here, there], [team("A", 1), team("B", 1, { tournamentId: "divB" })], [here.id]);
    expect(v.find((x) => x.code === "SQUAD_TOO_MANY_TEAMS")).toMatchObject({ count: 2, limit: 2, names: ["Max Muster"] });
  });
  it("three lists across the season are one too many", () => {
    const here = entry({ name: "Eva", fideId: "9", teamNumber: 2, reserveTeamNumber: 1, reserveRank: 1 });
    const there = entry({ name: "Eva", fideId: "9", leagueClubId: "B", teamNumber: null, reserveTeamNumber: 1, reserveRank: 1 });
    const v = judge([here, there], [team("A", 1), team("A", 2), team("B", 1, { tournamentId: "divB" })], [here.id]);
    expect(v.find((x) => x.code === "SQUAD_TOO_MANY_TEAMS")).toMatchObject({ count: 3, limit: 2 });
  });
  it("a rejected entry counts nowhere", () => {
    const here = entry({ name: "Max Muster", fideId: "123", teamNumber: 1 });
    const there = entry({ name: "Max Muster", fideId: "123", leagueClubId: "B", teamNumber: 1, status: "REJECTED" });
    expect(codes(judge([here, there], [team("A", 1)], [here.id]))).not.toContain("SQUAD_TOO_MANY_TEAMS");
  });
});

describe("SQUAD_RESERVE_NOT_HIGHER (§ 12 (3): Ersatz nur in einer höheren Mannschaft)", () => {
  it("a regular of team 2 may be a reserve of team 1, not of team 3", () => {
    const ok = entry({ name: "Up", teamNumber: 2, reserveTeamNumber: 1, reserveRank: 1 });
    const down = entry({ name: "Down", teamNumber: 2, reserveTeamNumber: 3, reserveRank: 1 });
    const teams = [team("A", 1), team("A", 2), team("A", 3)];
    expect(codes(judge([ok], teams))).toEqual([]);
    expect(judge([down], teams).find((v) => v.code === "SQUAD_RESERVE_NOT_HIGHER")).toMatchObject({ names: ["Down"] });
  });
  it("two divisions compare by their level, not by the team number", () => {
    // Team 3 plays a level above team 2 (an odd but possible season).
    const teams = [team("A", 2, { leagueLevel: 3 }), team("A", 3, { leagueLevel: 2 })];
    const index = seasonTeamIndex(teams);
    expect(compareTeamRank({ leagueClubId: "A", number: 3 }, { leagueClubId: "A", number: 2 }, index)).toBe("higher");
    const e = entry({ name: "Lvl", teamNumber: 2, reserveTeamNumber: 3, reserveRank: 1 });
    expect(codes(judge([e], teams))).not.toContain("SQUAD_RESERVE_NOT_HIGHER");
  });
  it("off with reserveOnlyHigher false", () => {
    const down = entry({ name: "Down", teamNumber: 2, reserveTeamNumber: 3, reserveRank: 1 });
    expect(codes(judge([down], [team("A", 2), team("A", 3, { rules: rules({ reserveOnlyHigher: false }) })]))).toEqual([]);
  });
});

describe("SQUAD_TOO_MANY_GUESTS (§ 6 (1) / § 17 (2): no guests in the team championship)", () => {
  it("a guest on a list of a division without guests", () => {
    const g = entry({ name: "Gast", isGuest: true });
    expect(judge([g], [team("A", 1)]).find((v) => v.code === "SQUAD_TOO_MANY_GUESTS")).toMatchObject({ count: 1, limit: 0 });
    expect(codes(judge([g], [team("A", 1, { rules: rules({ guestMax: 1 }) })]))).not.toContain("SQUAD_TOO_MANY_GUESTS");
  });
});

describe("SQUAD_TOP_BOARDS_RATING on a list", () => {
  it("judges the team's list in its order", () => {
    const top = rules({ topBoards: { count: 2, pool: 5, referenceDate: null } });
    const list = [1200, 2100, 2000, 1900, 1800, 1700].map((r, i) => entry({ name: `T${i}`, ratingNational: r }));
    expect(judge(list, [team("A", 1, { rules: top })]).find((v) => v.code === "SQUAD_TOP_BOARDS_RATING")).toMatchObject({ names: ["T0"] });
  });
});

describe("newSquadViolations / squadListBlocks", () => {
  it("only what the write made new blocks; one block per code", () => {
    const g1 = entry({ name: "G1", isGuest: true });
    const before = judge([g1], [team("A", 1)]);
    expect(newSquadViolations(before, judge([g1], [team("A", 1)]))).toEqual([]);
    const g2 = entry({ name: "G2", isGuest: true });
    const after = newSquadViolations(before, judge([g1, g2], [team("A", 1)]));
    const blocks = squadListBlocks(after, (refs) => refs.map((r) => `${r.leagueClubId} ${r.number}`).join(", "));
    expect(blocks).toMatchObject([{ code: "SQUAD_TOO_MANY_GUESTS", params: { team: "A 1", count: 2, limit: 0 } }]);
  });
});

describe("tooFewRegulars (§ 12 (1) Satz 2: mindestens die ersten acht)", () => {
  it("counts the regulars against the board count unless the division names a number", () => {
    const seven = Array.from({ length: 7 }, (_, i) => entry({ name: `R${i}` }));
    const reserve = entry({ name: "Res", teamNumber: 2, reserveTeamNumber: 1, reserveRank: 1 });
    expect(tooFewRegulars([...seven, reserve], team("A", 1))).toEqual({ count: 7, limit: 8 });
    expect(tooFewRegulars([...seven, entry({ name: "R8" })], team("A", 1))).toBeNull();
    expect(tooFewRegulars(seven, team("A", 1, { rules: rules({ regularsPerTeam: 6 }) }))).toBeNull();
  });
});
