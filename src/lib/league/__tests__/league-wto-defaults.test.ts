/**
 * League WTO port, phase 1 (docs/plans/league-wto-port.md; the rule text in
 * docs/plans/league-wto-rules.md): the squad-list rules (reader, text,
 * schema), the SVW regulation preset as the WTO, and the default a new
 * league division gets.
 */
import { describe, expect, it } from "vitest";
import { readDivisionSquadRules, regularsPerTeam, squadRulesText, WTO_SQUAD_RULES } from "../squad-rules";
import { divisionSquadRulesSchema, isValidSquadRulesText, normalizeSquadRulesText } from "@/lib/validations/league-squad-rules";
import { REGULATION_PRESET_IDS, REGULATION_PRESETS, regulationLineupRulesText } from "../regulation-presets";
import { hasLeagueSettings, leagueDefaultCreateData, LEAGUE_SETTING_DEFAULTS, takesLeagueDefaults } from "../league-defaults";
import { lineupRuleSettings, WTO_LINEUP_VALUES } from "../lineup-rules";
import { squadRulesForm, squadRulesFormText } from "@/components/tournament/form/division-squad-rules-logic";
import { lineupRulesForm, lineupRulesText } from "@/components/tournament/form/lineup-rules-logic";
import { tournamentDefaults, tournamentFormSchema } from "@/lib/validations/tournament";

describe("squad-list rules (SVW WTO § 12, § 6 (1), § 7)", () => {
  it("the WTO values: 16 per list, regulars = boards, two lists, reserve higher only, until the third-last round, no guests", () => {
    expect(WTO_SQUAD_RULES).toEqual({
      maxSize: 16,
      youthExtraPlaces: 0,
      regularsPerTeam: null,
      maxTeamsPerPlayer: 2,
      reserveOnlyHigher: true,
      changeWindow: { mode: "UNTIL_NTH_LAST_ROUND", lastRounds: 3, untilDate: null },
      lateApproval: true,
      guestMax: 0,
      topBoards: { count: null, pool: 5, referenceDate: null },
      allowJointTeams: false,
      jointTeamsPromote: false,
    });
    expect(regularsPerTeam(WTO_SQUAD_RULES, 8)).toBe(8);
    expect(regularsPerTeam({ ...WTO_SQUAD_RULES, regularsPerTeam: 6 }, 8)).toBe(6);
  });

  it("missing column / key = the WTO; read leniently, an unreadable value falls back per key", () => {
    expect(readDivisionSquadRules(null)).toEqual(WTO_SQUAD_RULES);
    expect(readDivisionSquadRules("not json")).toEqual(WTO_SQUAD_RULES);
    const r = readDivisionSquadRules('{"maxSize":12,"guestMax":"two","changeWindow":{"mode":"UNTIL_DATE","untilDate":"2026-12-31"},"topBoards":{"count":2}}');
    expect(r).toMatchObject({
      maxSize: 12,
      guestMax: 0,
      changeWindow: { mode: "UNTIL_DATE", lastRounds: 3, untilDate: "2026-12-31" },
      topBoards: { count: 2, pool: 5, referenceDate: null },
    });
  });

  it("the text stores only what differs from the WTO (all-WTO = null) and reads back", () => {
    expect(squadRulesText(WTO_SQUAD_RULES)).toBeNull();
    const changed = { ...WTO_SQUAD_RULES, maxTeamsPerPlayer: 1, topBoards: { count: 2, pool: 5, referenceDate: "08-01" } };
    const text = squadRulesText(changed)!;
    expect(JSON.parse(text)).toEqual({ maxTeamsPerPlayer: 1, topBoards: { count: 2, pool: 5, referenceDate: "08-01" } });
    expect(readDivisionSquadRules(text)).toEqual(changed);
  });

  it("the schema: strict, bounded, regulars within the list, top boards within the pool", () => {
    expect(divisionSquadRulesSchema.safeParse({}).success).toBe(true);
    expect(divisionSquadRulesSchema.safeParse({ maxSize: 16, regularsPerTeam: 8 }).success).toBe(true);
    expect(divisionSquadRulesSchema.safeParse({ maxSize: 6, regularsPerTeam: 8 }).success).toBe(false);
    expect(divisionSquadRulesSchema.safeParse({ topBoards: { count: 6, pool: 5 } }).success).toBe(false);
    expect(divisionSquadRulesSchema.safeParse({ bogus: 1 }).success).toBe(false);
    expect(isValidSquadRulesText(null)).toBe(true);
    expect(isValidSquadRulesText("{")).toBe(false);
    expect(normalizeSquadRulesText('{"maxSize":16}')).toBeNull();
    expect(normalizeSquadRulesText('{"maxSize":"x"}')).toBeNull();
    expect(normalizeSquadRulesText('{"maxSize":12}')).toBe('{"maxSize":12}');
  });

  it("the form shows the WTO values and stores the difference", () => {
    const form = squadRulesForm(null);
    expect(form).toEqual(WTO_SQUAD_RULES);
    expect(squadRulesFormText(form)).toBeNull();
    expect(squadRulesFormText({ ...form, allowJointTeams: true })).toBe('{"allowJointTeams":true}');
  });

  it("the tournament form takes valid squad rules for a team type and refuses them for an individual one", () => {
    const team = { ...tournamentDefaults, name: "Liga", type: "RR_TEAM" as const, boardCount: 8, matchPointsForBye: 0 };
    expect(tournamentFormSchema.safeParse({ ...team, leagueSquadRules: '{"maxSize":12}' }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...team, leagueSquadRules: '{"maxSize":0}' }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...team, leagueReportMode: "DIRECTOR", relegationMax: 3 }).success).toBe(true);
    expect(tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "X", leagueSquadRules: '{"maxSize":12}' }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "X", leagueReportMode: "CONFIRM" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "X", relegationMax: 2 }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...tournamentDefaults, name: "X", leagueReportMode: "DIRECT", relegationMax: null }).success).toBe(true);
  });
});

describe("lineup values in the division form (absent = WTO, null = off)", () => {
  it("the form shows the WTO values; switching one off stores an explicit null", () => {
    const form = lineupRulesForm(null);
    expect(form).toMatchObject({ forfeitCap: 2, lockInAppearances: 3, guestsPerMatch: null, violations: "WARN" });
    expect(lineupRulesText(form)).toBeNull();
    const text = lineupRulesText({ ...form, forfeitCap: null, guestsPerMatch: 2, postponeLastRound: false });
    expect(JSON.parse(text!)).toEqual({ forfeitCap: null, guestsPerMatch: 2, postponeLastRound: false });
    expect(lineupRuleSettings(text)).toMatchObject({ forfeitCap: null, guestQuota: 2, lockInAppearances: 3 });
  });
});

describe("the SVW preset is the WTO", () => {
  it("sets every regulation, report, lineup and list value of the WTO", () => {
    const svw = REGULATION_PRESETS.SVW;
    expect(svw.settings).toMatchObject({
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      leagueWithdrawnLast: true, // § 8 (3) / § 11 (3)
      leagueForfeitDeduction: true, // § 15 (6)
      leagueDeductionTitle: true, // § 15 (6) "Titel"
      leagueStrikeWithdrawnPercent: 50, // § 8 (2)
      leagueReportEntrySide: "HOME", // § 13 (1) e
      leagueReportMode: "DIRECT",
    });
    expect(svw.lineupValues).toMatchObject({ forfeitCap: 2, lockInAppearances: 3, guestsPerMatch: null, violations: "WARN" });
    expect(svw.squadRules).toEqual(WTO_SQUAD_RULES);
    expect(svw.tiebreaks).toEqual([
      { type: "TEAM_GAME_POINTS" },
      { type: "TEAM_DIRECT_ENCOUNTER", parameters: { miniTable: true } },
      { type: "TEAM_BERLIN" },
    ]);
    expect(svw.listRulesVerified).toBe(true);
  });

  it("the other presets keep their own table rules; their list rules are the WTO's, unverified", () => {
    for (const id of REGULATION_PRESET_IDS.filter((x) => x !== "SVW")) {
      expect(REGULATION_PRESETS[id].listRulesVerified, id).toBe(false);
      expect(REGULATION_PRESETS[id].squadRules, id).toEqual(WTO_SQUAD_RULES);
    }
    // NRW's Berlin count over all matches, as before the port.
    expect(REGULATION_PRESETS.NRW.tiebreaks.at(-1)).toEqual({ type: "TEAM_BERLIN", parameters: { allMatches: true } });
    expect(REGULATION_PRESETS.BUNDESLIGA.settings.leagueOutcomeHalfBoards).toBe(true);
  });

  it("merges its lineup values into the stored rules, keeping the switches", () => {
    const text = regulationLineupRulesText("SVW", '{"rules":{"sameDay":false},"forfeitCap":5}');
    expect(JSON.parse(text)).toEqual({ rules: { sameDay: false }, ...REGULATION_PRESETS.SVW.lineupValues });
    expect(JSON.parse(regulationLineupRulesText("SVW", "garbage"))).toEqual({ ...REGULATION_PRESETS.SVW.lineupValues });
    expect(WTO_LINEUP_VALUES.forfeitCap).toBe(2);
  });
});

describe("the default of a new league division", () => {
  const body = { type: "RR_TEAM" as const, boardCount: 8, matchPointsForBye: 2, ...LEAGUE_SETTING_DEFAULTS };

  it("no league setting = every column at its default", () => {
    expect(hasLeagueSettings(LEAGUE_SETTING_DEFAULTS)).toBe(false);
    expect(hasLeagueSettings({})).toBe(false);
    expect(hasLeagueSettings({ leagueStrikeWithdrawnPercent: 50 })).toBe(true);
    expect(hasLeagueSettings({ leagueReportEntrySide: "HOME" })).toBe(true);
    expect(hasLeagueSettings({ leagueLineupRules: '{"forfeitCap":1}' })).toBe(true);
  });

  it("only a team type, not a test copy, without a league setting, in a LEAGUE_SEASON", () => {
    expect(takesLeagueDefaults(body)).toBe(true);
    expect(takesLeagueDefaults({ ...body, type: "SWISS" })).toBe(false);
    expect(takesLeagueDefaults({ ...body, isTestCopy: true })).toBe(false);
    expect(leagueDefaultCreateData(body, "STANDARD")).toBeNull();
    expect(leagueDefaultCreateData(body, null)).toBeNull();
    expect(leagueDefaultCreateData({ ...body, leagueWithdrawnLast: true }, "LEAGUE_SEASON")).toBeNull();
  });

  it("writes the SVW preset; a cup keeps its tiebreaks; a bye that no longer fits becomes 0", () => {
    const out = leagueDefaultCreateData(body, "LEAGUE_SEASON")!;
    expect(out.data).toMatchObject({ ...REGULATION_PRESETS.SVW.settings, matchPointsForBye: 2, leagueSquadRules: null });
    expect(JSON.parse(out.data.leagueLineupRules as string)).toEqual(REGULATION_PRESETS.SVW.lineupValues);
    expect(out.tiebreaks?.map((t) => t.type)).toEqual(["TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER", "TEAM_BERLIN"]);
    expect(leagueDefaultCreateData({ ...body, type: "KNOCKOUT_TEAM" }, "LEAGUE_SEASON")!.tiebreaks).toBeNull();
    expect(leagueDefaultCreateData({ ...body, matchPointsForBye: 7 }, "LEAGUE_SEASON")!.data.matchPointsForBye).toBe(0);
    // The written columns pass the form's rules for a team type.
    const form = { ...tournamentDefaults, name: "Liga", type: "RR_TEAM" as const, boardCount: 8, ...out.data };
    const parsed = tournamentFormSchema.safeParse(form);
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });
});
