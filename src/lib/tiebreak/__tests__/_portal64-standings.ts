/**
 * The Portal64 standings oracle on OpenPairing's side
 * (docs/plans/team-leagues-diff-findings.md, "Portal64 oracle"): a season of
 * the golden (`fixtures/real/portal64/standings.json`, recorded by
 * scripts/portal64-oracle/run.ts) replayed through OpenPairing's team
 * standings (`calculateTeamMatchScore` → `buildTeamContext` →
 * `rankTeamStandings`), and the comparison with Portal64's final table.
 *
 * Underscore prefix: a helper module, vitest-free (scripts import its types).
 */
import type { GameResult, TiebreakType } from "@/generated/prisma/client";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import { berlinMatchCount } from "../team-berlin";
import { buildTeamContext, teamCreditsMatch } from "../team-context";
import { divisionZones } from "@/lib/league/zones";
import { teamRecords } from "./league-fixture";
import { rankTeamStandings, type TeamRankingOptions } from "../team-ranking";
import { decidingBorders, forfeitDeductibleBoardPoints } from "../league-options";
import { teamUnplayedCreditCutoffs } from "../withdrawal";
import { withStoredCutoffs } from "../withdrawal-cutoffs";
import type { TeamContext, TeamData, TeamPairingData, TeamRoundData, TeamStandingsRow, TeamTournamentSettings } from "../team-types";

/**
 * One board of a match from the home team's side: 1 / 0 / = played;
 * + / - won by forfeit (home / away) with both players named; x both
 * forfeited (named); > / < the away / home seat left empty (the present
 * player wins by forfeit); _ both seats empty.
 */
export type BoardCode = "1" | "0" | "=" | "+" | "-" | "x" | ">" | "<" | "_";

export interface OracleSeason {
  id: string;
  /** Teams numbered 1..teams (Portal64's draw number "Los"). */
  teams: number;
  boards: number;
  cycles: 1 | 2;
  /** Teams withdrawn (Mannschaft.bis set / Team.active = false). */
  withdrawn: number[];
  /** Points deducted by the league (Portal64 Extra strafenMP / strafenBP). */
  penalties: { team: number; mp: number; bp: number }[];
  /** Promotion / relegation places (the marks of the final table). */
  up: number;
  down: number;
  rounds: {
    round: number;
    /** away null: a bye. boards null: a match without a result (struck / not played). */
    matches: { home: number; away: number | null; boards: string | null }[];
  }[];
}

/** mp, bu, buS, so, wins, played, deduction, withdrawn — once per team and season (`teamValues`). */
export type Portal64TeamValues = [number, number | null, number | null, number | null, number, number, number, boolean];
/** team, rank, bp, marks — one per table row, in Portal64's order (`tableRow`). */
export type Portal64TableRow = [number, number, number, string[]];

export interface StandingsGolden {
  meta: Record<string, unknown>;
  configs: { name: string; extra: Record<string, string> }[];
  seasons: {
    id: string;
    input: OracleSeason;
    output: { teams: Record<string, Portal64TeamValues>; tables: Record<string, Portal64TableRow[]> };
  }[];
}

export const teamId = (n: number) => `T${String(n).padStart(2, "0")}`;
export const teamNumber = (id: string) => Number(id.slice(1));

type Board = TeamPairingData["boardPairings"][number];

/**
 * A board code as the BoardPairing row OpenPairing holds (the home player as
 * White, as `league-fixture.ts` replays the real seasons): a seat left
 * empty is the present player's `WHITE_WIN_FORFEIT` against no one, as
 * `buildMatchBoards` writes it; both seats empty: no row.
 */
export function boardRow(code: BoardCode, board: number, home: number, away: number): Board | null {
  const h = `P${home}-${board}`;
  const a = `P${away}-${board}`;
  const played: Partial<Record<BoardCode, GameResult>> = {
    "1": "WHITE_WIN",
    "0": "BLACK_WIN",
    "=": "DRAW",
    "+": "WHITE_WIN_FORFEIT",
    "-": "BLACK_WIN_FORFEIT",
    x: "DOUBLE_FORFEIT",
  };
  if (code === "_") return null;
  if (code === ">") return { boardNumber: board, whitePlayerId: h, blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true };
  if (code === "<") return { boardNumber: board, whitePlayerId: a, blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: false };
  return { boardNumber: board, whitePlayerId: h, blackPlayerId: a, result: played[code] as GameResult, whiteIsHome: true };
}

export interface SeasonReplay {
  teams: TeamData[];
  rounds: TeamRoundData[];
  settings: TeamTournamentSettings;
}

/**
 * The season as OpenPairing's inputs: match points 2/1/0, a bye worth nothing
 * (as the leagues score it), every round `scheduled` (a round robin written
 * in one go); a match without a result is a 0–0 without boards and a withdrawn
 * team is `withdrawn` (Team.active = false) — the Phase 1 replay
 * (`league-fixture.ts`). Starting ranks are the team numbers.
 */
export function replaySeason(season: OracleSeason): SeasonReplay {
  const teams: TeamData[] = Array.from({ length: season.teams }, (_, i) => ({
    id: teamId(i + 1),
    name: teamId(i + 1),
    shortName: null,
    startingRank: i + 1,
    averageRating: 0,
    ...(season.withdrawn.includes(i + 1) ? { withdrawn: true } : {}),
  }));
  const rounds: TeamRoundData[] = season.rounds.map((r) => ({
    roundNumber: r.round,
    scheduled: true,
    teamPairings: r.matches.map((m) => {
      if (m.away === null) return { homeTeamId: teamId(m.home), awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] };
      const away = m.away;
      const boardPairings = (m.boards ?? "")
        .split("")
        .map((c, i) => boardRow(c as BoardCode, i + 1, m.home, away))
        .filter((b): b is Board => b !== null);
      const { homeScore, awayScore } = calculateTeamMatchScore(boardPairings, new Set(), new Set());
      return { homeTeamId: teamId(m.home), awayTeamId: teamId(away), homeScore, awayScore, boardPairings };
    }),
  }));
  const settings: TeamTournamentSettings = {
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 0,
    matchPointsForBye: 0,
    boardCount: season.boards,
  };
  return { teams, rounds, settings };
}

/**
 * The division settings OpenPairing compares under (Phase 2b): the real
 * regulation options of an SVW division, set as a league director would set
 * them for the season Portal64 ranked — no emulation.
 * - `penalties`: the season's deductions as `TeamPenalty` rows (P5).
 * - `withdrawnLast`: `Tournament.leagueWithdrawnLast` (P6; Portal64's sort
 *   key `zurueckgezogen`).
 * - the stored withdrawal round (`Team.withdrawnAfterRound`, P7): the last
 *   round in which the withdrawn team has a result — the round the director
 *   enters in the withdraw dialog; its results up to it stand. P7 is closed
 *   for a round stored this way only: a withdrawal without a named round
 *   keeps OpenPairing's inference (Phase 2b review finding 2).
 * - `forfeitDeduction`: `Tournament.leagueForfeitDeduction` (P8, SVW WTO
 *   § 15 (6) as the regulation words it, at the season's deciding borders).
 * `boardPoints` is the one emulation left: Portal64's board points where its
 * § 15 (6) (`checkByes`) deducts otherwise than the regulation (finding P8,
 * residual) — the real deduction is off then.
 */
export interface LeagueSettings {
  penalties?: boolean;
  withdrawnLast?: boolean;
  storedWithdrawal?: boolean;
  forfeitDeduction?: boolean;
  /** `Tournament.leagueDeductionTitle`: the first place's border decides even when it is no promotion border (open question, P8). */
  deductionTitle?: boolean;
  /** Portal64's board points (by team number) instead of OpenPairing's: the residual P8. */
  boardPoints?: ReadonlyMap<number, number>;
}

/**
 * The SVW settings Portal64 is compared under (every option on;
 * `leagueDeductionTitle` off — Portal64's former practice, P8). The SVW
 * preset has it on since the league WTO port (§ 15 (6) names the title); that
 * comparison is the `p8TitleOption` case.
 */
export const SVW_SETTINGS: LeagueSettings = { penalties: true, withdrawnLast: true, storedWithdrawal: true, forfeitDeduction: true };

/** The round a withdrawn team's results stand up to: its last round with a result (`Team.withdrawnAfterRound`). */
export function storedWithdrawalRounds(season: OracleSeason): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of season.withdrawn) {
    let last = 0;
    for (const r of season.rounds) {
      if (r.matches.some((m) => m.boards !== null && m.away !== null && (m.home === t || m.away === t))) last = Math.max(last, r.round);
    }
    out.set(teamId(t), last);
  }
  return out;
}

export function seasonContext(season: OracleSeason, settings: LeagueSettings = {}): { ctx: TeamContext; teams: TeamData[]; rounds: TeamRoundData[] } {
  const { teams, rounds, settings: tournament } = replaySeason(season);
  const withdrawnIds = new Set(season.withdrawn.map(teamId));
  const cutoffs = settings.storedWithdrawal
    ? withStoredCutoffs(teamUnplayedCreditCutoffs([...withdrawnIds], rounds), withdrawnIds, storedWithdrawalRounds(season))
    : undefined;
  const ctx = buildTeamContext(teams, rounds, tournament, cutoffs);
  for (const [team, bp] of settings.boardPoints ?? []) {
    // Portal64's board points are after its penalties: OpenPairing deducts those itself.
    const penalty = settings.penalties ? season.penalties.filter((p) => p.team === team).reduce((s, p) => s + p.bp, 0) : 0;
    ctx.teamGamePoints.set(teamId(team), bp + penalty);
  }
  return { ctx, teams, rounds };
}

/** OpenPairing's final table: match points, then `chain`, under the division's `settings`. */
export function openPairingTable(season: OracleSeason, chain: readonly ChainEntry[], settings: LeagueSettings = {}): TeamStandingsRow[] {
  return openPairingSeason(season, chain, settings).rows;
}

/**
 * OpenPairing's wins and matches of each team (team number → [wins, played]),
 * read from the context its table is built on (`teamRecords`, shared with
 * the real-season harness): the matches against an opponent the standings
 * credit to the team, won when it earned more match points. A match without
 * a result (struck, not played) is a 0–0 in OpenPairing's replay and counts
 * like any other credited match.
 */
export function openPairingRecord(ctx: TeamContext): Map<number, [number, number]> {
  return new Map([...teamRecords(ctx)].map(([id, r]) => [teamNumber(id), [r.wins, r.played]]));
}

/** Per team number: the matches the context credits to it that have no result (`boards` null in the season). */
function noResultMatches(ctx: TeamContext, season: OracleSeason): Map<number, number> {
  const out = new Map<number, number>(Array.from({ length: season.teams }, (_, i) => [i + 1, 0]));
  ctx.rounds.forEach((round) => {
    const source = season.rounds.find((r) => r.round === round.roundNumber);
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId === null) continue;
      const home = teamNumber(tp.homeTeamId);
      const away = teamNumber(tp.awayTeamId);
      if (source?.matches.find((m) => m.home === home && m.away === away)?.boards !== null) continue;
      for (const [self, n] of [
        [tp.homeTeamId, home],
        [tp.awayTeamId, away],
      ] as const) {
        if (teamCreditsMatch(ctx.teams, ctx.creditCutoffs, self, tp, round.roundNumber)) out.set(n, (out.get(n) ?? 0) + 1);
      }
    }
  });
  return out;
}

function openPairingSeason(
  season: OracleSeason,
  chain: readonly ChainEntry[],
  settings: LeagueSettings,
): { rows: TeamStandingsRow[]; ctx: TeamContext } {
  const { ctx, teams, rounds } = seasonContext(season, settings);
  const withdrawn = season.withdrawn.length;
  const options: TeamRankingOptions = {
    penalties: settings.penalties ? season.penalties.map((p) => ({ teamId: teamId(p.team), matchPoints: p.mp, boardPoints: p.bp })) : [],
    withdrawnLast: settings.withdrawnLast === true,
    forfeitDeduction:
      settings.forfeitDeduction && !settings.boardPoints
        ? {
            deductible: forfeitDeductibleBoardPoints(rounds, season.boards),
            borders: decidingBorders(
              { promotionSlots: season.up, relegationSlots: season.down, leagueDeductionTitle: settings.deductionTitle === true },
              season.teams - withdrawn,
            ),
          }
        : null,
  };
  return { rows: rankTeamStandings(ctx, teams, chain.map(({ type, parameters }) => ({ tiebreakType: type, parameters })), options).rows, ctx };
}

// ------------------------------------------------- Portal64's definitions

/** Every match of a season with a result, as (home, away, homeBP, awayBP, boards). */
export function playedMatches(season: OracleSeason) {
  const { rounds } = replaySeason(season);
  const out: { home: number; away: number; hs: number; as: number; boards: Board[] }[] = [];
  rounds.forEach((r, i) => {
    r.teamPairings.forEach((tp, j) => {
      const src = season.rounds[i].matches[j];
      if (tp.awayTeamId === null || src.boards === null) return;
      out.push({ home: teamNumber(tp.homeTeamId), away: teamNumber(tp.awayTeamId), hs: tp.homeScore, as: tp.awayScore, boards: tp.boardPairings });
    });
  });
  return out;
}

/**
 * Portal64's "Bu" and "So" (tabellensortierung.php, constructor) restated on
 * OpenPairing's numbers, to check that the golden's values follow the
 * definition the findings name: with match points 2/1/0 (mpSieg ≠ 0) Bu is
 * the sum of the opponents' BOARD points and So the sum of opponent's board
 * points × 2 / 1 / 0 for a won / drawn / lost match (a 0:0 is no draw);
 * both read the board points after the penalties.
 */
export function portal64BuSo(season: OracleSeason): Map<number, { bu: number; so: number }> {
  const bp = new Map<number, number>();
  for (const m of playedMatches(season)) {
    bp.set(m.home, (bp.get(m.home) ?? 0) + m.hs);
    bp.set(m.away, (bp.get(m.away) ?? 0) + m.as);
  }
  for (const p of season.penalties) bp.set(p.team, (bp.get(p.team) ?? 0) - p.bp);
  const out = new Map<number, { bu: number; so: number }>();
  for (let t = 1; t <= season.teams; t++) out.set(t, { bu: 0, so: 0 });
  for (const m of playedMatches(season)) {
    for (const [self, opp, own, their] of [
      [m.home, m.away, m.hs, m.as],
      [m.away, m.home, m.as, m.hs],
    ] as const) {
      const v = out.get(self) as { bu: number; so: number };
      const oppBp = bp.get(opp) ?? 0;
      v.bu += oppBp;
      v.so += oppBp * (own > their ? 2 : own === their && own > 0 ? 1 : 0);
    }
  }
  return out;
}

/**
 * Portal64's pairwise direct comparison of two teams level on match and
 * board points (tabellensortierung::cmp), restated: "DV" counts the direct
 * matches each won on board points (+1 / −1 per match, a drawn match 0),
 * "BW" compares the Berlin count of the direct matches only. Returns the
 * team Portal64 puts first, or null when the key does not separate them.
 */
export function portal64PairwiseKey(season: OracleSeason, key: "DV" | "BW", a: number, b: number): number | null {
  let score = 0;
  let berlinA = 0;
  let berlinB = 0;
  for (const m of playedMatches(season)) {
    if (!((m.home === a && m.away === b) || (m.home === b && m.away === a))) continue;
    const aHome = m.home === a;
    const [own, their] = aHome ? [m.hs, m.as] : [m.as, m.hs];
    if (own !== their) score += own > their ? 1 : -1;
    const { home, away } = berlinMatchCount(m.boards, season.boards);
    berlinA += aHome ? home : away;
    berlinB += aHome ? away : home;
  }
  if (key === "DV") return score === 0 ? null : score > 0 ? a : b;
  return berlinA === berlinB ? null : berlinA > berlinB ? a : b;
}

/** Match points, board points and Berlin count of each team of `group` over the matches among them. */
export function directKeys(season: OracleSeason, group: readonly number[]): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>(group.map((t) => [t, [0, 0, 0]]));
  for (const m of playedMatches(season)) {
    if (!out.has(m.home) || !out.has(m.away)) continue;
    const { home, away } = berlinMatchCount(m.boards, season.boards);
    const h = out.get(m.home) as [number, number, number];
    const a = out.get(m.away) as [number, number, number];
    h[0] += m.hs > m.as ? 2 : m.hs === m.as && m.hs > 0 ? 1 : 0;
    a[0] += m.as > m.hs ? 2 : m.hs === m.as && m.as > 0 ? 1 : 0;
    h[1] += m.hs;
    a[1] += m.as;
    h[2] += home;
    a[2] += away;
  }
  return out;
}

const compareKeys = (x: readonly number[], y: readonly number[]) => {
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
  return 0;
};

/** Whether `ranks` order the group by `keys` (higher first, equal keys = shared rank). */
export function ranksFollow(ranks: ReadonlyMap<number, number>, keys: ReadonlyMap<number, readonly number[]>): boolean {
  const teams = [...keys.keys()];
  for (const x of teams) {
    for (const y of teams) {
      if (x >= y) continue;
      const c = compareKeys(keys.get(x) as number[], keys.get(y) as number[]);
      const rx = ranks.get(x) as number;
      const ry = ranks.get(y) as number;
      if (c === 0 ? rx !== ry : Math.sign(c) !== Math.sign(rx - ry)) return false;
    }
  }
  return true;
}

// ------------------------------------------------------ the comparison

export interface ChainEntry {
  type: TiebreakType;
  parameters?: Record<string, unknown>;
}

/**
 * Each Portal64 sort configuration of the golden and the OpenPairing chain a
 * director would set for it. Phase 2b: Portal64's Berlin count (`BW`) is the
 * Berlin count of the direct matches (TEAM_BERLIN without a parameter since
 * the league WTO port; `directEncounterOnly` before it — P9 / F5), and
 * `svw1`'s direct comparison is the SVW mini-table (`miniTable`, P13).
 */
export const CHAINS: Record<string, ChainEntry[]> = {
  "mp-bp": [{ type: "TEAM_GAME_POINTS" }],
  "mp-bp-bw": [{ type: "TEAM_GAME_POINTS" }, { type: "TEAM_BERLIN" }],
  "mp-bp-dv-bw": [
    { type: "TEAM_GAME_POINTS" },
    { type: "TEAM_DIRECT_ENCOUNTER" },
    { type: "TEAM_BERLIN" },
  ],
  "mp-bp-so": [{ type: "TEAM_GAME_POINTS" }, { type: "TEAM_SONNEBORN_BERGER" }],
  svw1: [
    { type: "TEAM_GAME_POINTS" },
    { type: "TEAM_DIRECT_ENCOUNTER", parameters: { miniTable: true } },
    { type: "TEAM_BERLIN" },
  ],
};

/**
 * Findings (docs/plans/team-leagues-diff-findings.md, "Portal64 oracle"):
 *   P5, P6, P7 closed by Phase 2b: compared under the real settings (`SVW_SETTINGS`)
 *   P8  SVW WTO § 15 (6): Portal64's `checkByes` deducts otherwise than the
 *       regulation's rule OpenPairing implements (residual seasons; Portal64's
 *       board points taken there, team by team, as listed waivers)
 *   P9  Berlin count of the direct matches (Portal64) vs of all matches (TEAM_BERLIN)
 *   P10 Portal64's pairwise "DV" vs TEAM_DIRECT_ENCOUNTER (FIDE C.07 art. 6)
 *   P11 Portal64's "So" (opponents' board points × 2/1/0) vs TEAM_SONNEBORN_BERGER
 *   P12 the SVW preset "svw1" orders a tie against SVW WTO § 15 (2) (Portal64 bugs)
 *   P13 SVW WTO § 15 (2) mini-table (MP, then BP of the whole group) vs C.07 art. 6 subsets
 *   P21 SVW WTO § 11 (3): a withdrawn team goes down in addition to the
 *       relegation places (league WTO port, phase 6); Portal64 lets it take
 *       one — verified per cell: Portal64's mark is the one the old rule
 *       (relegation places minus the withdrawn teams) gives
 */

/** The cells of a table row the comparison reads: Portal64's value against OpenPairing's. */
export type CellColumn = "mp" | "bp" | "wins" | "played" | "rank" | "marks";
export const CELL_COLUMNS: readonly CellColumn[] = ["mp", "bp", "wins", "played", "rank", "marks"];

/**
 * One cell where OpenPairing differs from Portal64, with the finding that
 * explains it — the unit `expectations.json` waives (final review M6). Both
 * values are pinned, so a change on either side fails, and every cell not
 * listed must agree exactly.
 */
export interface Cell {
  season: string;
  team: number;
  column: CellColumn;
  portal64: number | string;
  openPairing: number | string;
  finding: string;
  /**
   * rank only: the cell lies in a tie group of three or more whose Portal64
   * order comes from a pairwise key (`BW`, `DV`), which need not be
   * transitive there, so Portal64's order was not checked against its own
   * definition. OpenPairing's rank is pinned all the same.
   */
  unverified?: true;
}

export interface Verdict {
  /** The findings of the season's cells, sorted. */
  findings: string[];
  /** What no finding explains (the test fails on any). */
  unexplained: string[];
  /** Every cell that differs and is explained, in team then column order. */
  cells: Cell[];
  /** Tie groups ordered differently, with the finding and whether Portal64's own definition was checked on them. */
  groups: { teams: number[]; finding: string; verified: boolean }[];
  /**
   * OpenPairing's own § 15 (6) result under `settings` (team number → board
   * points deducted; teams with none left out) — pinned for the residual P8
   * seasons in `expectations.json`, where the comparison takes Portal64's
   * board points (Phase 2b review finding 9).
   */
  deductions: Record<string, number>;
}

type SeasonEntry = StandingsGolden["seasons"][number];

/**
 * The columns Portal64 computes once per season (`teamValues`: the same in
 * every sort configuration) — their waivers are listed once
 * (`seasonWaivers`); the others per configuration (`waivers`).
 */
export const SEASON_COLUMNS: readonly CellColumn[] = ["mp", "wins", "played"];

const cellKey = (c: Cell) => `${c.season}|${c.team}|${c.column}`;

/**
 * The cells that differ from the listed waivers: `unlisted` = an actual cell
 * no waiver names, or one whose values / finding differ from its waiver's;
 * `vanished` = a waiver whose cell no longer differs, or differs otherwise.
 */
export function waiverDiff(actual: readonly Cell[], listed: readonly Cell[]): { unlisted: Cell[]; vanished: Cell[] } {
  const same = (a: Cell | undefined, b: Cell) => a !== undefined && JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
  const byKey = new Map(listed.map((c) => [cellKey(c), c]));
  const actualByKey = new Map(actual.map((c) => [cellKey(c), c]));
  return {
    unlisted: actual.filter((c) => !same(byKey.get(cellKey(c)), c)),
    vanished: listed.filter((w) => !same(actualByKey.get(cellKey(w)), w)),
  };
}

/** A cell with its keys in one order (a waiver read from JSON may list them in another). */
function normalize(c: Cell): Cell {
  return {
    season: c.season,
    team: c.team,
    column: c.column,
    portal64: c.portal64,
    openPairing: c.openPairing,
    finding: c.finding,
    ...(c.unverified ? { unverified: true as const } : {}),
  };
}

/** A row's zone mark as Portal64 writes it (its CSS classes, joined; "" = none). */
function portal64Mark(m: { zone: "PROMOTION" | "RELEGATION" | null; undecided: boolean; playoff?: boolean }): string {
  if (m.zone === null) return "";
  const stichkampf = m.undecided || m.playoff === true;
  if (m.zone === "PROMOTION") return stichkampf ? "aufstiegStichkampf" : "aufsteiger";
  return stichkampf ? "abstiegStichkampf" : "absteiger";
}

const cellOrder = (a: Cell, b: Cell) =>
  a.season.localeCompare(b.season) || a.team - b.team || CELL_COLUMNS.indexOf(a.column) - CELL_COLUMNS.indexOf(b.column);

export function compareSeason(entry: SeasonEntry, config: string, settings: LeagueSettings = SVW_SETTINGS): Verdict {
  const season = entry.input;
  const T = entry.output.teams;
  const p64 = entry.output.tables[config];
  const chain = CHAINS[config];
  const unexplained: string[] = [];
  const cells: Cell[] = [];
  const cell = (team: number, column: CellColumn, portal64: number | string, openPairing: number | string, finding: string, unverified = false) =>
    cells.push({ season: entry.id, team, column, portal64, openPairing, finding, ...(unverified ? { unverified: true as const } : {}) });
  const groups: Verdict["groups"] = [];
  const done = (): Verdict => ({
    findings: [...new Set(cells.map((c) => c.finding))].sort(),
    unexplained,
    cells: cells.sort(cellOrder),
    groups,
    deductions,
  });

  // A — match and board points, wins and matches, under the division's real settings.
  const real = openPairingSeason(season, chain, settings);
  const deductions: Record<string, number> = {};
  for (const r of real.rows) if (r.forfeitDeduction) deductions[String(teamNumber(r.teamId))] = r.forfeitDeduction;
  const op = new Map(real.rows.map((r) => [teamNumber(r.teamId), [r.matchPoints, r.gamePoints]]));
  const record = openPairingRecord(real.ctx);
  const noResult = noResultMatches(real.ctx, season);
  const boardPoints = new Map<number, number>();
  for (const [team, , bp] of p64) {
    const [mp, opBp] = op.get(team) as number[];
    const [p64Mp, , , , wins, played, deduction] = T[team];
    const [opWins, opPlayed] = record.get(team) as [number, number];
    if (mp !== p64Mp) unexplained.push(`team ${team}: MP ${p64Mp} (Portal64) vs ${mp}`);
    if (wins !== opWins) unexplained.push(`team ${team}: wins ${wins} (Portal64) vs ${opWins}`);
    if (played !== opPlayed) {
      // A match stored without a result (struck, or not played: a 0–0
      // without boards in the replay) is a match in OpenPairing's context
      // and none in Portal64's count, which reads the matches with a result.
      if (opPlayed - played === noResult.get(team)) cell(team, "played", played, opPlayed, "P4");
      else unexplained.push(`team ${team}: matches ${played} (Portal64) vs ${opPlayed}`);
    }
    if (bp !== opBp) {
      // The two § 15 (6) deductions differ (Portal64's `checkByes` against the
      // regulation's rule): Portal64's board points lie between the undeducted
      // ones and those less the deduction Portal64 reports possible. The cell
      // is a waiver (pinned with both values); B ranks on Portal64's value.
      const ours = real.rows.find((r) => r.teamId === teamId(team))?.forfeitDeduction ?? 0;
      const undeducted = opBp + ours;
      if ((deduction > 0 || ours > 0) && bp <= undeducted && undeducted - bp <= deduction) {
        boardPoints.set(team, bp);
        cell(team, "bp", bp, opBp, "P8");
      } else unexplained.push(`team ${team}: BP ${bp} (Portal64) vs ${opBp}`);
    }
  }
  if (unexplained.length > 0) return done();

  // B — the order under the real settings (withdrawn teams last). In a
  // residual P8 season the table is ranked on Portal64's board points: the
  // waived bp cells above (every other team's board points are equal), with
  // OpenPairing's own deduction off.
  if (boardPoints.size > 0) for (const [team, , bp] of p64) boardPoints.set(team, bp);
  const rows = boardPoints.size > 0 ? openPairingTable(season, chain, { ...settings, boardPoints }) : real.rows;

  // C — what is left must be the order inside a group level on (withdrawn, MP, BP).
  const opRank = new Map(rows.map((r) => [teamNumber(r.teamId), r.rank]));
  const p64Rank = new Map(p64.map((r) => [r[0], r[1]]));
  const key = (t: number) => `${T[t][7]}|${T[t][0]}|${p64.find((r) => r[0] === t)?.[2]}`;
  const byKey = new Map<string, number[]>();
  for (const [t] of p64) byKey.set(key(t), [...(byKey.get(key(t)) ?? []), t]);
  const groupFinding = new Map<string, { finding: string; verified: boolean }>();
  for (const members of byKey.values()) {
    const same = members.every((t) => opRank.get(t) === p64Rank.get(t));
    if (same) continue;
    const min = (m: Map<number, number>) => Math.min(...members.map((t) => m.get(t) as number));
    const max = (m: Map<number, number>) => Math.max(...members.map((t) => m.get(t) as number));
    if (members.length < 2 || min(opRank) !== min(p64Rank) || max(opRank) > min(opRank) + members.length - 1) {
      unexplained.push(`teams ${members.join(",")}: ranks ${members.map((t) => p64Rank.get(t)).join(",")} (Portal64) vs ${members.map((t) => opRank.get(t)).join(",")}`);
      continue;
    }
    const verdict = tieGroupFinding(entry, config, members, p64Rank);
    if (verdict === null) {
      unexplained.push(`teams ${members.join(",")}: Portal64's order follows none of its definitions (${config})`);
      continue;
    }
    groupFinding.set(key(members[0]), verdict);
    groups.push({ teams: [...members].sort((a, b) => a - b), ...verdict });
    for (const t of members) {
      if (opRank.get(t) !== p64Rank.get(t)) cell(t, "rank", p64Rank.get(t) as number, opRank.get(t) as number, verdict.finding, !verdict.verified);
    }
  }

  // D — the promotion / relegation marks: `divisionZones` on OpenPairing's
  // table with the season's whole counts. A mark that differs because its
  // tie group is ordered differently (C: a rank in the group differs, which
  // can move a shared rank across a border) carries the group's finding.
  const zones = divisionZones(
    rows.map((r) => ({ rank: r.rank, withdrawn: r.withdrawn === true })),
    { promotionSlots: season.up, relegationSlots: season.down },
  );
  const opMark = new Map(rows.map((r, i) => [teamNumber(r.teamId), portal64Mark(zones[i])]));
  // P21: the marks under the rule before phase 6 (a withdrawn team took a
  // relegation place, and was marked only in a division with relegation
  // places): the relegation places minus the withdrawn teams.
  const withdrawnCount = rows.filter((r) => r.withdrawn === true).length;
  const withdrawnTakesPlace =
    withdrawnCount > 0
      ? (() => {
          const old = divisionZones(
            rows.map((r) => ({ rank: r.rank, withdrawn: r.withdrawn === true })),
            { promotionSlots: season.up, relegationSlots: Math.max(0, season.down - withdrawnCount) },
          );
          return new Map(rows.map((r, i) => [teamNumber(r.teamId), r.withdrawn === true ? (season.down > 0 ? portal64Mark(zones[i]) : "") : portal64Mark(old[i])]));
        })()
      : null;
  for (const [team, , , marks] of p64) {
    const theirs = marks.join(" ");
    const ours = opMark.get(team) as string;
    if (theirs === ours) continue;
    const group = groupFinding.get(key(team));
    if (group) cell(team, "marks", theirs, ours, group.finding, !group.verified);
    else if (withdrawnTakesPlace?.get(team) === theirs) cell(team, "marks", theirs, ours, "P21");
    else unexplained.push(`team ${team}: marks "${theirs}" (Portal64) vs "${ours}"`);
  }
  return done();
}

/**
 * Which finding explains Portal64's order of a tie group that OpenPairing
 * orders differently, after checking — where Portal64's definition is a
 * pairwise one, on pairs — that Portal64 followed its own definition.
 */
function tieGroupFinding(
  entry: SeasonEntry,
  config: string,
  members: number[],
  p64Rank: ReadonlyMap<number, number>,
): { finding: string; verified: boolean } | null {
  const season = entry.input;
  const pairFollows = (first: number | null, [a, b]: number[]) =>
    first === null ? p64Rank.get(a) === p64Rank.get(b) : (p64Rank.get(first) as number) < (p64Rank.get(first === a ? b : a) as number);
  switch (config) {
    case "mp-bp-bw":
      if (members.length > 2) return { finding: "P9", verified: false };
      return pairFollows(portal64PairwiseKey(season, "BW", members[0], members[1]), members) ? { finding: "P9", verified: true } : null;
    case "mp-bp-dv-bw": {
      if (members.length > 2) return { finding: "P10", verified: false };
      const dv = portal64PairwiseKey(season, "DV", members[0], members[1]);
      if (dv !== null) return pairFollows(dv, members) ? { finding: "P10", verified: true } : null;
      return pairFollows(portal64PairwiseKey(season, "BW", members[0], members[1]), members) ? { finding: "P9", verified: true } : null;
    }
    case "mp-bp-so": {
      const keys = new Map(members.map((t) => [t, [entry.output.teams[t][3] ?? 0]]));
      return ranksFollow(p64Rank, keys) ? { finding: "P11", verified: true } : null;
    }
    case "svw1": {
      // SVW WTO § 15 (2): among the tied teams, match points, board points,
      // then the Berlin count of their direct matches.
      const keys = directKeys(season, members);
      if (!ranksFollow(p64Rank, keys)) return { finding: "P12", verified: true };
      // Portal64 is right; OpenPairing differs where the Berlin count decides
      // (P9), or in a group of three or more where match points split off
      // some teams and the rest differ in direct board points (P13: C.07
      // starts a new subset with match points again, § 15 (2) ranks the
      // whole group by match points, then board points).
      const mpBp = [...keys.values()].map((k) => [k[0], k[1]]);
      const berlinDecides = mpBp.some((k, i) => mpBp.some((o, j) => j !== i && o[0] === k[0] && o[1] === k[1]));
      if (berlinDecides) return { finding: "P9", verified: true };
      const mpSplitsSome = new Set(mpBp.map((k) => k[0])).size > 1;
      const bpSplitsRest = mpBp.some((k, i) => mpBp.some((o, j) => j !== i && o[0] === k[0] && o[1] !== k[1]));
      return members.length >= 3 && mpSplitsSome && bpSplitsRest ? { finding: "P13", verified: true } : null;
    }
  }
  return null;
}
