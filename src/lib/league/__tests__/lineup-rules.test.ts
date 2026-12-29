import {
  CROSS_TEAM_RULES,
  LINEUP_RULES,
  LINEUP_RULE_BLOCKS,
  NO_CROSS_TEAM_FACTS,
  checkEmptySeatResults,
  checkLineupSide,
  checkMatchLineups,
  lineupRuleOfBlock,
  lineupRuleSettings,
  readDivisionLineupRules,
  ruleApplies,
  teamListPosition,
  type CrossTeamFacts,
  type LineupRuleSettings,
  type LineupSeat,
  type LineupSideInput,
  type SquadFacts,
  resolveDivisionLineupValues,
  spieltagKeys,
  spieltagOf,
  sameDayWrongHere,
  type SameDayConflict,
} from "../lineup-rules";
import { compareTeamRankFacts } from "../team-lists";
import { BLOCKS } from "@/lib/blocks/definitions";

const entry = (rank: number, extra: Partial<SquadFacts> = {}): SquadFacts => ({
  entryId: `e${rank}`,
  rank,
  // A regular of team 1 (the side's team) unless a test says otherwise.
  teamNumber: 1,
  reserveTeamNumber: null,
  reserveRank: null,
  isGuest: false,
  status: "APPROVED",
  validFrom: null,
  validUntil: null,
  ...extra,
});

const seat = (board: number, squad: SquadFacts | null, person?: string): LineupSeat => ({
  board,
  person: person ?? squad?.entryId ?? `player:${board}`,
  squad,
});

const all = (values: Partial<Omit<LineupRuleSettings, "enabled">> = {}): LineupRuleSettings => ({
  // The value rules off unless a test names them (a missing key is the WTO value).
  ...lineupRuleSettings(JSON.stringify({ forfeitCap: null, lockInAppearances: null })),
  ...values,
});

const side = (seats: LineupSeat[], squad: SquadFacts[], teamNumber: number | null = 1): LineupSideInput => ({
  side: "home",
  teamNumber,
  squad,
  seats,
});

const match = { boardCount: 4, matchDate: new Date("2026-10-11T12:00:00Z") };
const rulesOf = (vs: { rule: string }[]) => vs.map((v) => v.rule);

describe("settings", () => {
  test("every rule is on by default; a missing value is the WTO's, null switches a value rule off", () => {
    const s = lineupRuleSettings(null);
    expect(LINEUP_RULES.every((r) => s.enabled[r])).toBe(true);
    expect(ruleApplies(s, "boardOrder")).toBe(true);
    // SVW WTO § 14 (3) Satz 4 (two forfeits) and § 12 (3) Satz 3 (the third nomination).
    expect(s).toMatchObject({ forfeitCap: 2, lockInAppearances: 3, guestQuota: null, minPlayers: null });
    for (const r of ["forfeitCap", "lockIn"] as const) expect(ruleApplies(s, r)).toBe(true);
    for (const r of ["minPlayers", "guestQuota"] as const) expect(ruleApplies(s, r)).toBe(false);
    const v = lineupRuleSettings('{"minPlayers":6,"forfeitCap":1,"guestsPerMatch":1,"lockInAppearances":4}');
    expect(v).toMatchObject({ minPlayers: 6, forfeitCap: 1, guestQuota: 1, lockInAppearances: 4 });
    for (const r of ["minPlayers", "forfeitCap", "guestQuota", "lockIn"] as const) expect(ruleApplies(v, r)).toBe(true);
    const off = lineupRuleSettings('{"forfeitCap":null,"lockInAppearances":null}');
    for (const r of ["forfeitCap", "lockIn"] as const) expect(ruleApplies(off, r)).toBe(false);
  });

  test("the values of phase 1: violations, postponement flags; resolved with the WTO defaults", () => {
    expect(resolveDivisionLineupValues(null)).toEqual({
      minPlayers: null,
      forfeitCap: 2,
      lockInAppearances: 3,
      guestsPerMatch: null,
      violations: "WARN",
      weekendIsOneDay: true,
      postponeLastRound: true,
      postponePastNextRound: true,
    });
    // League WTO port, phase 4: § 15 (3) / (7): half the boards, rounded up, when the division's boards are known.
    expect(resolveDivisionLineupValues(null, 8).minPlayers).toBe(4);
    expect(resolveDivisionLineupValues(null, 5).minPlayers).toBe(3);
    expect(resolveDivisionLineupValues('{"minPlayers":null}', 8).minPlayers).toBeNull();
    expect(resolveDivisionLineupValues('{"minPlayers":6,"weekendIsOneDay":false}', 8)).toMatchObject({ minPlayers: 6, weekendIsOneDay: false });
    expect(resolveDivisionLineupValues('{"violations":"HOLD","postponeLastRound":false,"guestsPerMatch":2}')).toMatchObject({
      violations: "HOLD",
      postponeLastRound: false,
      postponePastNextRound: true,
      guestsPerMatch: 2,
    });
    expect(readDivisionLineupRules('{"violations":"SOMETIMES","postponeLastRound":"yes"}')).toEqual({ rules: {} });
  });

  test("a division switches a rule off; the stored text is read leniently", () => {
    const s = lineupRuleSettings(JSON.stringify({ rules: { boardOrder: false, bogus: true } }));
    expect(s.enabled.boardOrder).toBe(false);
    expect(ruleApplies(s, "boardOrder")).toBe(false);
    expect(readDivisionLineupRules("not json")).toEqual({});
    expect(readDivisionLineupRules({ minPlayers: -1, forfeitCap: 1.5 })).toEqual({ rules: {}, minPlayers: null, forfeitCap: null });
  });

  test("each rule has its block; only duplicate is not acknowledgeable", () => {
    for (const r of LINEUP_RULES) {
      const code = LINEUP_RULE_BLOCKS[r];
      expect(BLOCKS[code]).toBeDefined();
      expect(lineupRuleOfBlock(code)).toBe(r);
      expect(BLOCKS[code].overridable).toBe(r !== "duplicate");
    }
    expect(lineupRuleOfBlock("ROUNDS_LIMIT_REACHED")).toBeNull();
    expect([...CROSS_TEAM_RULES].sort()).toEqual(["forfeitCap", "lockIn", "sameDay"]);
  });
});

describe("single-team rules", () => {
  const squad = [1, 2, 3, 4, 5, 6].map((r) => entry(r));

  test("a lineup in rank order with every board staffed breaks no rule", () => {
    const s = side([seat(1, squad[0]), seat(2, squad[1]), seat(3, squad[2]), seat(4, squad[3])], squad);
    expect(checkLineupSide(s, match, all(), NO_CROSS_TEAM_FACTS)).toEqual([]);
  });

  test("boardOrder: a lower rank above a higher one", () => {
    const s = side([seat(1, squad[1]), seat(2, squad[0]), seat(3, squad[2]), seat(4, squad[3])], squad);
    expect(checkLineupSide(s, match, all(), NO_CROSS_TEAM_FACTS)).toEqual([{ rule: "boardOrder", side: "home", board: 2 }]);
  });

  test("tooHigh: two boards below the place the rank gives (one is allowed)", () => {
    // Ranks 1, 2, 3 absent: rank 4 is first in the list and sits on board 3.
    const ok = side([seat(1, squad[4]), seat(2, squad[3])], squad);
    expect(rulesOf(checkLineupSide(ok, match, all(), NO_CROSS_TEAM_FACTS))).toEqual(["boardOrder"]);
    const s = side([seat(1, squad[4]), seat(2, squad[5]), seat(3, squad[0])], squad);
    const v = checkLineupSide(s, match, all(), NO_CROSS_TEAM_FACTS).filter((x) => x.rule === "tooHigh");
    expect(v).toEqual([{ rule: "tooHigh", side: "home", board: 3, person: "e1", params: { position: 1 } }]);
  });

  test("teamListPosition: the team's list — its regulars by rank, then its reserves by reserve place (WTO § 12 (1))", () => {
    const list = [
      entry(1, { teamNumber: 1 }),
      entry(2, { teamNumber: 2 }),
      entry(3, { teamNumber: 3, reserveTeamNumber: 2, reserveRank: 2 }),
      entry(4, { teamNumber: 3, reserveTeamNumber: 2, reserveRank: 1 }),
    ];
    expect(teamListPosition({ teamNumber: 2, squad: list }, seat(1, list[1]))).toBe(1);
    expect(teamListPosition({ teamNumber: 2, squad: list }, seat(1, list[3]))).toBe(2);
    expect(teamListPosition({ teamNumber: 2, squad: list }, seat(1, list[2]))).toBe(3);
    // Not on team 2's list: no position.
    expect(teamListPosition({ teamNumber: 2, squad: list }, seat(1, list[0]))).toBeNull();
    expect(teamListPosition({ teamNumber: 2, squad: list }, seat(1, null))).toBeNull();
  });

  test("emptyNotLast: an empty board above a staffed one; empty boards at the bottom are fine", () => {
    const bottom = side([seat(1, squad[0]), seat(2, squad[1])], squad);
    expect(checkLineupSide(bottom, match, all(), NO_CROSS_TEAM_FACTS)).toEqual([]);
    const gap = side([seat(1, squad[0]), seat(3, squad[1])], squad);
    expect(checkLineupSide(gap, match, all(), NO_CROSS_TEAM_FACTS)).toEqual([{ rule: "emptyNotLast", side: "home", board: 2 }]);
  });

  test("duplicate: every board of the player", () => {
    const s = side([seat(1, squad[0]), seat(2, squad[1]), seat(3, squad[0])], squad);
    const v = checkLineupSide(s, match, all(), NO_CROSS_TEAM_FACTS).filter((x) => x.rule === "duplicate");
    expect(v).toEqual([{ rule: "duplicate", side: "home", board: null, boards: [1, 3], person: "e1" }]);
  });

  test("minPlayers with its value", () => {
    const s = side([seat(1, squad[0])], squad);
    expect(checkLineupSide(s, match, all({ minPlayers: 2 }), NO_CROSS_TEAM_FACTS)).toEqual([
      { rule: "minPlayers", side: "home", board: null, params: { count: 1, limit: 2 } },
    ]);
  });

  test("notInSquad, notApproved, notValid, teamList (WTO § 12 (1) / (3): the team's list only)", () => {
    const pending = entry(1, { teamNumber: 2, status: "PENDING" });
    const expired = entry(2, { teamNumber: 2, validUntil: "2026-10-01" });
    const later = entry(3, { teamNumber: 2, validFrom: "2026-10-12" });
    // A regular of the higher team 1 is not on team 2's list (the old rule let him
    // play "up" and refused him "down"; the WTO knows only the team's list).
    const regularOfOne = entry(4, { teamNumber: 1 });
    const s = side(
      [seat(1, pending), seat(2, expired), seat(3, later), seat(4, regularOfOne), seat(5, null, "player:x")],
      [pending, expired, later, regularOfOne],
      2,
    );
    const v = checkLineupSide(s, { ...match, boardCount: 5 }, all(), NO_CROSS_TEAM_FACTS);
    expect(v.map((x) => [x.rule, x.board])).toEqual([
      ["notApproved", 1],
      ["notValid", 2],
      ["notValid", 3],
      ["teamList", 4],
      ["notInSquad", 5],
    ]);
  });

  test("teamList: a reserve of the team plays; a regular of a lower team or an entry on no team does not", () => {
    const reserve = entry(5, { teamNumber: 2, reserveTeamNumber: 1, reserveRank: 1 });
    const lower = entry(6, { teamNumber: 2 });
    const none = entry(7, { teamNumber: null });
    const s = side([seat(1, entry(1)), seat(2, reserve), seat(3, lower), seat(4, none)], [entry(1), reserve, lower, none], 1);
    expect(checkLineupSide(s, match, all(), NO_CROSS_TEAM_FACTS).filter((x) => x.rule === "teamList").map((x) => x.board)).toEqual([3, 4]);
  });

  test("notValid needs the match date; the validity day counts in the league time zone", () => {
    const e = entry(1, { validUntil: "2026-10-11" });
    const s = side([seat(1, e)], [e]);
    expect(checkLineupSide(s, { ...match, matchDate: null }, all(), NO_CROSS_TEAM_FACTS)).toEqual([]);
    expect(checkLineupSide(s, { ...match, matchDate: new Date("2026-10-11T21:30:00Z") }, all(), NO_CROSS_TEAM_FACTS)).toEqual([]);
    expect(rulesOf(checkLineupSide(s, { ...match, matchDate: new Date("2026-10-11T22:30:00Z") }, all(), NO_CROSS_TEAM_FACTS))).toEqual(["notValid"]);
  });

  test("guestQuota with the season's value", () => {
    const g1 = entry(1, { isGuest: true });
    const g2 = entry(2, { isGuest: true });
    const s = side([seat(1, g1), seat(2, g2)], [g1, g2]);
    expect(checkLineupSide(s, match, all({ guestQuota: 2 }), NO_CROSS_TEAM_FACTS)).toEqual([]);
    expect(checkLineupSide(s, match, all({ guestQuota: 1 }), NO_CROSS_TEAM_FACTS)).toEqual([
      { rule: "guestQuota", side: "home", board: null, params: { count: 2, limit: 1 } },
    ]);
  });

  test("a rule switched off is not checked", () => {
    const off = lineupRuleSettings(JSON.stringify({ rules: { notInSquad: false, emptyNotLast: false, tooHigh: false } }));
    const s = side([seat(1, null, "player:a"), seat(3, squad[0])], squad);
    expect(checkLineupSide(s, match, off, NO_CROSS_TEAM_FACTS)).toEqual([]);
  });
});

describe("cross-team rules", () => {
  const facts = (f: Partial<CrossTeamFacts>): CrossTeamFacts => ({ ...NO_CROSS_TEAM_FACTS, scope: "season", ...f });
  const e1 = entry(1);

  // League WTO port, phase 4 (rewritten): SVW WTO § 14 (3) Satz 4 — a player who
  // failed to appear twice *within one team* is no longer eligible for that team;
  // the count is of earlier matches, at the cap (not above it), this board aside.
  test("forfeitCap (WTO § 14 (3) Satz 4): the player's earlier forfeits for this team, at the cap", () => {
    const s = side([seat(1, e1)], [e1]);
    const forTeams = (byTeam: [number, number][]) => facts({ earlierForfeitsByTeam: new Map([["e1", new Map(byTeam)]]) });
    expect(checkLineupSide(s, match, all({ forfeitCap: 2 }), forTeams([[1, 1]]))).toEqual([]);
    expect(checkLineupSide(s, match, all({ forfeitCap: 2 }), forTeams([[1, 2]]))).toEqual([
      { rule: "forfeitCap", side: "home", board: 1, person: "e1", params: { count: 2, limit: 2 } },
    ]);
    // Forfeits for another team of the club do not count for this one.
    expect(checkLineupSide(s, match, all({ forfeitCap: 2 }), forTeams([[2, 5]]))).toEqual([]);
    // This board's own forfeit is no earlier one.
    const lost = { ...match, outcomes: new Map([[1, { homeForfeit: true, awayForfeit: false }]]) };
    expect(checkLineupSide(s, lost, all({ forfeitCap: 2 }), forTeams([[1, 1]]))).toEqual([]);
    // Without the per-team counts (a caller of the season total), the total counts.
    expect(rulesOf(checkLineupSide(s, match, all({ forfeitCap: 2 }), facts({ earlierForfeits: new Map([["e1", 2]]), earlierForfeitsByTeam: undefined })))).toEqual(["forfeitCap"]);
  });

  test("lockIn (WTO § 12 (3) Satz 3: festgespielt): the nominations in the higher team the player is a reserve of", () => {
    const reserve = entry(3, { teamNumber: 3, reserveTeamNumber: 1, reserveRank: 1 });
    const s = side([seat(1, reserve)], [reserve], 3);
    const nominated = (n: number) => facts({ nominations: new Map([["e3", new Map([[1, n], [2, 7]])]]) });
    // Two nominations in team 1: still eligible in team 3; the third locks him in.
    expect(checkLineupSide(s, match, all({ lockInAppearances: 3 }), nominated(2))).toEqual([]);
    expect(checkLineupSide(s, match, all({ lockInAppearances: 3 }), nominated(3))).toEqual([
      { rule: "lockIn", side: "home", board: 1, person: "e3", params: { count: 3, limit: 3, team: 1 } },
    ]);
    // In the higher team itself nothing is locked; a team he is not on the list of is not counted (team 2: 7).
    const inHigher = side([seat(1, reserve)], [reserve], 1);
    expect(rulesOf(checkLineupSide(inHigher, match, all({ lockInAppearances: 3 }), nominated(3)))).toEqual([]);
  });

  test("sameDay: another match's lineup on the same league day", () => {
    const s = side([seat(1, e1)], [e1]);
    expect(checkLineupSide(s, match, all(), facts({ sameDayMatches: new Map([["e1", 1]]) }))).toEqual([
      { rule: "sameDay", side: "home", board: 1, person: "e1", params: { count: 1 } },
    ]);
  });

  // League WTO port, phase 4: § 12 (4) Satz 1 — "nur für eine Mannschaft".
  test("sameDay: only another team's lineup counts; the same team twice on one Spieltag is no breach", () => {
    const s = side([seat(1, e1)], [e1]);
    const byTeam = (rows: [number, number][]) => facts({ sameDayMatches: new Map([["e1", 9]]), sameDayByTeam: new Map([["e1", new Map(rows)]]) });
    expect(checkLineupSide(s, match, all(), byTeam([[1, 1]]))).toEqual([]);
    expect(checkLineupSide(s, match, all(), byTeam([[1, 1], [2, 1]]))).toEqual([
      { rule: "sameDay", side: "home", board: 1, person: "e1", params: { count: 1 } },
    ]);
  });
});

// League WTO port, phase 4 review: which of two nominations on one Spieltag is
// the wrong one (§ 15 (4) Satz 3, § 15 (3) Satz 4), and "ranghöher" by the
// squad rules' comparison (§ 12 (3), `compareTeamRankFacts`).
describe("the wrong nomination of a Spieltag", () => {
  const rank = (number: number, tournamentId = "d", leagueLevel: number | null = null) => ({ leagueClubId: "c", number, tournamentId, leagueLevel });
  const sat = new Date("2026-10-10T12:00:00Z");
  const sun = new Date("2026-10-11T12:00:00Z");
  const other = (c: Partial<SameDayConflict>): SameDayConflict => ({ matchId: "m2", team: 2, rank: rank(2), at: sun, postponedOnly: false, playedThere: false, ...c });

  test("§ 15 (4) Satz 3: eligible where he actually played", () => {
    expect(sameDayWrongHere({ at: sat, team: 1, rank: rank(1), played: true }, other({ playedThere: false }))).toBe(false);
    expect(sameDayWrongHere({ at: sat, team: 1, rank: rank(1), played: false }, other({ playedThere: true }))).toBe(true);
  });

  test("§ 15 (4) Satz 3: played in neither (or both) — only in the lower-ranked team", () => {
    expect(sameDayWrongHere({ at: sat, team: 1, rank: rank(1), played: false }, other({}))).toBe(true);
    expect(sameDayWrongHere({ at: sun, team: 2, rank: rank(2), played: false }, other({ team: 1, rank: rank(1), at: sat }))).toBe(false);
    expect(sameDayWrongHere({ at: sat, team: 1, rank: rank(1), played: true }, other({ playedThere: true }))).toBe(true);
    // Divisions of different levels: the level decides, not the club team number.
    expect(sameDayWrongHere({ at: sat, team: 1, rank: rank(1, "low", 5), played: false }, other({ rank: rank(2, "high", 3) }))).toBe(false);
  });

  test("§ 15 (3) Satz 4: a postponement — wrongly nominated in the team playing at the later date, whatever was played", () => {
    const later = new Date("2026-11-21T12:00:00Z");
    expect(sameDayWrongHere({ at: later, team: 2, rank: rank(2), played: true }, other({ team: 1, rank: rank(1), at: sat, postponedOnly: true }))).toBe(true);
    expect(sameDayWrongHere({ at: sat, team: 1, rank: rank(1), played: false }, other({ at: later, postponedOnly: true, playedThere: true }))).toBe(false);
  });

  test("checkLineupSide: the finding lands on the wrong side only", () => {
    const e1 = entry(1);
    const cross: CrossTeamFacts = { ...NO_CROSS_TEAM_FACTS, scope: "season", sameDayConflicts: new Map([["e1", [other({})]]]) };
    const s1 = { ...side([seat(1, e1)], [e1], 1), rank: rank(1) };
    expect(rulesOf(checkLineupSide(s1, { ...match, matchDate: sat }, all(), cross))).toEqual(["sameDay"]);
    const e2 = entry(1, { teamNumber: 2 });
    const s2 = { ...side([seat(1, e2, "e1")], [e2], 2), rank: rank(2) };
    const back: CrossTeamFacts = { ...cross, sameDayConflicts: new Map([["e1", [other({ team: 1, rank: rank(1), at: sat })]]]) };
    expect(rulesOf(checkLineupSide(s2, { ...match, matchDate: sun }, all(), back))).toEqual([]);
    // Played here (a game at the board, no forfeit): team I is right after all.
    const played = { ...match, matchDate: sat, outcomes: new Map([[1, { homeForfeit: false, awayForfeit: false }]]) };
    expect(rulesOf(checkLineupSide(s1, played, all(), cross))).toEqual([]);
  });

  test("compareTeamRankFacts: the division's level across divisions, the club team number within one", () => {
    expect(compareTeamRankFacts(rank(2, "a", 1), rank(1, "b", 2))).toBe("higher");
    expect(compareTeamRankFacts(rank(1, "a", 2), rank(2, "a", 2))).toBe("higher");
    expect(compareTeamRankFacts(rank(1, "a", null), rank(2, "b", 3))).toBe("higher");
    expect(compareTeamRankFacts({ ...rank(1), leagueClubId: "x" }, rank(2))).toBe("unknown");
  });

  test("lockIn compares by the division's level where the reserve team's division is known", () => {
    // A regular of team 1 (level 3) who is a reserve of team 2 playing two levels higher (level 1).
    const reserve = entry(3, { teamNumber: 1, reserveTeamNumber: 2, reserveRank: 1 });
    const s = { ...side([seat(1, reserve)], [reserve], 1), rank: rank(1, "low", 3) };
    const nominated = (level: number) =>
      ({
        ...NO_CROSS_TEAM_FACTS,
        scope: "season",
        nominations: new Map([["e3", new Map([[2, 3]])]]),
        nominationRanks: new Map([["e3", new Map([[2, rank(2, "high", level)]])]]),
      }) as CrossTeamFacts;
    expect(rulesOf(checkLineupSide(s, match, all({ lockInAppearances: 3 }), nominated(1)))).toEqual(["lockIn"]);
    // The reserve team plays lower: no lock-in (by number alone team 2 would never lock team 1).
    expect(rulesOf(checkLineupSide(s, match, all({ lockInAppearances: 3 }), nominated(4)))).toEqual([]);
  });
});

describe("the Spieltag (SVW WTO § 12 (4))", () => {
  test("Saturday and Sunday of a weekend are one Spieltag where the division says so", () => {
    // 2026-10-10 is a Saturday, 2026-10-11 a Sunday, 2026-10-12 a Monday (league time).
    expect(spieltagOf(new Date("2026-10-10T12:00:00Z"), true)).toBe("weekend:2026-10-10");
    expect(spieltagOf(new Date("2026-10-11T12:00:00Z"), true)).toBe("weekend:2026-10-10");
    expect(spieltagOf(new Date("2026-10-12T12:00:00Z"), true)).toBe("2026-10-12");
    // Off (women's, youth, seniors' championships): every day is its own.
    expect(spieltagOf(new Date("2026-10-11T12:00:00Z"), false)).toBe("2026-10-11");
    // Sunday 23:30 in Berlin is still Sunday (UTC Sunday 21:30).
    expect(spieltagOf(new Date("2026-10-11T21:30:00Z"), true)).toBe("weekend:2026-10-10");
  });

  test("a postponed match counts on its original Spieltag too (Satz 3); no date, no Spieltag", () => {
    const moved = spieltagKeys(new Date("2026-11-21T12:00:00Z"), new Date("2026-10-11T12:00:00Z"), true);
    expect(moved.sort()).toEqual(["weekend:2026-10-10", "weekend:2026-11-21"]);
    expect(spieltagKeys(null, null, true)).toEqual([]);
    expect(spieltagKeys(new Date("2026-10-10T12:00:00Z"), new Date("2026-10-11T12:00:00Z"), true)).toEqual(["weekend:2026-10-10"]);
  });
});

describe("the match", () => {
  const e = [1, 2].map((r) => entry(r));
  test("emptyNotForfeit: an empty seat whose board is not lost by forfeit by that side", () => {
    const input = {
      boardCount: 2,
      matchDate: null,
      home: side([seat(1, e[0])], e),
      away: { ...side([seat(1, e[0]), seat(2, e[1])], e), side: "away" as const },
      outcomes: new Map([
        [1, { homeForfeit: false, awayForfeit: false }],
        [2, { homeForfeit: false, awayForfeit: false }],
      ]),
    };
    expect(checkEmptySeatResults(input, all())).toEqual([{ rule: "emptyNotForfeit", side: null, board: 2 }]);
    input.outcomes.set(2, { homeForfeit: true, awayForfeit: false });
    expect(checkMatchLineups(input, all())).toEqual([]);
  });

  test("a side without a lineup is not judged", () => {
    expect(checkMatchLineups({ boardCount: 2, matchDate: null, home: null, away: null, outcomes: new Map([[1, { homeForfeit: false, awayForfeit: false }]]) }, all())).toEqual([]);
  });
});
