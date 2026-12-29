/**
 * SVW WTO rules no Portal64 check can be recorded for (league WTO port,
 * phase 8; finding P27 in docs/plans/team-leagues-diff-findings.md): the
 * cases are hand-derived from the rule text, each naming its sentence
 * (fixtures/crafted/wto/README.md), and run through the production rules.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NO_CROSS_TEAM_FACTS, checkLineupSide, lineupRuleSettings, type SquadFacts } from "../lineup-rules";
import { squadListViolations, type SeasonTeam, type TeamListEntry } from "../team-lists";
import { WTO_SQUAD_RULES } from "../squad-rules";

const DIR = join(__dirname, "fixtures/crafted/wto");
const read = <T,>(file: string): T => JSON.parse(readFileSync(join(DIR, file), "utf8"));

interface LockInCase {
  id: string;
  wto: string;
  regular: number;
  reserve: number | null;
  nominations: Record<string, number>;
  fielding: number;
  lockedIn: boolean;
  levels?: Record<string, number>;
  lockInAppearances?: null;
}

interface TeamListCase {
  id: string;
  wto: string;
  teams: [string, number, number][];
  entries: { person: number; club: string; team: number; reserve?: number }[] | string;
  codes: string[];
}

describe("festgespielt (SVW WTO § 12 (3) Satz 3), hand-derived", () => {
  const { cases } = read<{ cases: LockInCase[] }>("lock-in.json");

  test.each(cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const settings = lineupRuleSettings(JSON.stringify(c.lockInAppearances === null ? { lockInAppearances: null } : {}));
    const squad: SquadFacts = {
      entryId: "e1",
      rank: 1,
      teamNumber: c.regular,
      reserveTeamNumber: c.reserve,
      reserveRank: c.reserve === null ? null : 1,
      isGuest: false,
      status: "APPROVED",
      validFrom: null,
      validUntil: null,
    };
    const rankOf = (n: number) => ({ leagueClubId: "A", number: n, tournamentId: `d${c.levels?.[n] ?? 1}`, leagueLevel: c.levels?.[n] ?? null });
    const nominations = new Map([["p1", new Map(Object.entries(c.nominations).map(([team, n]) => [Number(team), n]))]]);
    const violations = checkLineupSide(
      { side: "home", teamNumber: c.fielding, ...(c.levels ? { rank: rankOf(c.fielding) } : {}), squad: [squad], seats: [{ board: 1, person: "p1", squad }] },
      { boardCount: 1, matchDate: new Date("2026-11-08T10:00:00Z") },
      settings,
      {
        ...NO_CROSS_TEAM_FACTS,
        nominations,
        ...(c.levels ? { nominationRanks: new Map([["p1", new Map(Object.keys(c.nominations).map((t) => [Number(t), rankOf(Number(t))]))]]) } : {}),
      },
    );
    expect(violations.some((v) => v.rule === "lockIn"), c.wto).toBe(c.lockedIn);
  });
});

describe("team lists (SVW WTO § 12 (1) Satz 2, § 12 (3) Satz 1–2), hand-derived", () => {
  const { cases } = read<{ cases: TeamListCase[] }>("team-lists.json");

  test.each(cases.map((c) => [c.id, c] as const))("%s", (_id, c) => {
    const teams: SeasonTeam[] = c.teams.map(([club, number, level]) => ({
      teamId: `${club}${number}`,
      name: `${club} ${number}`,
      leagueClubId: club,
      secondLeagueClubId: null,
      clubTeamNumber: number,
      tournamentId: `d${level}`,
      divisionName: `Level ${level}`,
      leagueLevel: level,
      boardCount: 8,
      rules: WTO_SQUAD_RULES,
    }));
    // "N regulars of A I": N different persons on club A's list for team 1.
    type Raw = Exclude<TeamListCase["entries"], string>[number];
    const raw: Raw[] = typeof c.entries === "string" ? Array.from({ length: Number(c.entries.split(" ")[0]) }, (_, i) => ({ person: 100 + i, club: "A", team: 1 })) : c.entries;
    const ranks = new Map<string, number>();
    const entries: TeamListEntry[] = raw.map((e, i) => {
      const rank = (ranks.get(e.club) ?? 0) + 1;
      ranks.set(e.club, rank);
      return {
        id: `e${i}`,
        leagueClubId: e.club,
        rank,
        name: `Player ${e.person}`,
        teamNumber: e.team,
        reserveTeamNumber: e.reserve ?? null,
        reserveRank: e.reserve === undefined ? null : rank,
        isGuest: false,
        status: "APPROVED",
        birthDate: null,
        fideId: String(e.person),
        nationalId: null,
        pkz: null,
        dwzIndex: null,
        email: null,
        ratingNational: 1500,
        ratingInternational: 0,
      };
    });
    const codes = squadListViolations({
      entries,
      teams,
      seasonEndYear: 2027,
      clubIds: new Set(teams.map((t) => t.leagueClubId)),
      entryIds: new Set(entries.map((e) => e.id)),
    }).map((v) => v.code);
    expect([...new Set(codes)].sort(), c.wto).toEqual([...c.codes].sort());
  });
});
