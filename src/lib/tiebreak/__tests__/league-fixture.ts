/**
 * Replays a league season fixture (`fixtures/real/<producer>/*.json`, written
 * by `scripts/fetch-league-fixtures.ts`, or a hand-built one in `crafted/`)
 * through OpenPairing's own team standings code: the board results become
 * `BoardPairing`-shaped rows, OpenPairing computes the match scores from them
 * (`calculateTeamMatchScore`), builds the team context (`buildTeamContext`) and
 * ranks the teams (`rankTeamStandings`) — the pure core of
 * `calculateTeamStandings`, no database.
 *
 * `diffAgainstTable` lists every place where the result differs from the
 * published final table; the harness compares that list with the explained
 * `knownDifferences` of `expectations.json` (docs/plans/team-leagues-diff-findings.md).
 */
import { readFileSync } from "node:fs";
import type { GameResult, TiebreakType } from "@/generated/prisma/client";
import { calculateTeamMatchScore } from "@/lib/pairing/team-score";
import { buildTeamContext, teamCreditsMatch } from "../team-context";
import { struckWithdrawnTeams } from "../withdrawal";
import { rankTeamStandings } from "../team-ranking";
import type { TeamContext, TeamData, TeamPairingData, TeamRoundData, TeamStandingsRow, TeamTournamentSettings } from "../team-types";

/** A board result from the home team's side, as the publishers print it. */
export type FixtureResult = "1:0" | "0:1" | "½:½" | "+:-" | "-:+" | "-:-";

export interface LeagueFixture {
  producer: string;
  id: string;
  title: string;
  boards: number;
  teams: { id: string; name: string }[];
  rounds: {
    round: number;
    matches: {
      home: string;
      away: string | null;
      score: [number, number] | null;
      boards: { board: number; home: string | null; away: string | null; result: FixtureResult }[];
    }[];
  }[];
  table: { rank: number; team: string; played: number; mp: number; bp: number }[];
}

export interface FixtureExpectation {
  file: string;
  /** Teams the publisher lists as withdrawn (`Team.active = false`). */
  withdrawn?: string[];
  /**
   * The tiebreak orders the season is replayed with. The first is the
   * harness's common order (match points → board points → Berlin count);
   * further ones are the league's own regulation where it differs.
   */
  chains: TiebreakChain[];
}

/** One tiebreak of a chain: its type, or its type with `TiebreakConfig.parameters`. */
export type ChainTiebreak = TiebreakType | { type: TiebreakType; parameters: Record<string, unknown> };

export interface TiebreakChain {
  name: string;
  /** The tiebreak order after match points (`TiebreakConfig`, priority order). */
  tiebreaks: ChainTiebreak[];
  /**
   * The regulation option `Tournament.leagueStrikeWithdrawnPercent` (SVW WTO
   * § 8 (2), finding F2): a withdrawn team that came to fewer than this
   * percentage of its matches has them struck. Absent: off.
   */
  strikeWithdrawnBelowPercent?: number;
  knownDifferences: KnownDifference[];
}

export interface TableDifference {
  team: string;
  field: "rank" | "mp" | "bp" | "played";
  published: number;
  openPairing: number;
}

export interface KnownDifference extends TableDifference {
  /** The finding in docs/plans/team-leagues-diff-findings.md. */
  finding: string;
  /** Why: the regulation / rule OpenPairing does not apply. */
  rule: string;
}

export interface MatchScoreDifference {
  round: number;
  home: string;
  away: string;
  published: [number, number];
  openPairing: [number, number];
}

export function loadFixture(path: string): LeagueFixture {
  return JSON.parse(readFileSync(path, "utf8")) as LeagueFixture;
}

type Board = TeamPairingData["boardPairings"][number];

/**
 * One published board as OpenPairing stores it. Colours are not published
 * consistently, so the home player sits as White (`whiteIsHome`); neither the
 * match score, the match points nor the Berlin count depend on colour. A seat
 * left empty is the board `buildMatchBoards` writes for it: the present player
 * as White without an opponent, `WHITE_WIN_FORFEIT`. Both seats empty: no row.
 */
export function toBoard(b: LeagueFixture["rounds"][number]["matches"][number]["boards"][number]): Board | null {
  const { home, away, result } = b;
  if (home === null && away === null) return null;
  if (home === null || away === null) {
    const present = (home ?? away) as string;
    const presentWon = home !== null ? result === "+:-" : result === "-:+";
    const outcome: GameResult = presentWon ? "WHITE_WIN_FORFEIT" : result === "-:-" ? "DOUBLE_FORFEIT" : "BLACK_WIN_FORFEIT";
    if (outcome === "BLACK_WIN_FORFEIT") {
      throw new Error(`board ${b.board}: the empty seat cannot win (${result})`);
    }
    return { boardNumber: b.board, whitePlayerId: present, blackPlayerId: null, result: outcome, whiteIsHome: home !== null };
  }
  const byResult: Record<FixtureResult, GameResult> = {
    "1:0": "WHITE_WIN",
    "0:1": "BLACK_WIN",
    "½:½": "DRAW",
    "+:-": "WHITE_WIN_FORFEIT",
    "-:+": "BLACK_WIN_FORFEIT",
    "-:-": "DOUBLE_FORFEIT",
  };
  return { boardNumber: b.board, whitePlayerId: home, blackPlayerId: away, result: byResult[result], whiteIsHome: true };
}

export interface Replay {
  teams: TeamData[];
  rounds: TeamRoundData[];
  settings: TeamTournamentSettings;
  scoreDifferences: MatchScoreDifference[];
}

/**
 * The fixture as OpenPairing's inputs. A bye ("spielfrei") is a bye row worth
 * nothing (the leagues give no points for it: `matchPointsForBye` and
 * `pointsForBye` 0); a match with no published result and no boards (a
 * withdrawn team's match struck from the table) is a 0–0 without boards —
 * what OpenPairing holds for a match neither team came to. Every round is
 * `scheduled` (a round robin written in one go). Starting ranks follow the
 * team names, so a level pair is never ordered by the published table.
 */
export function replay(fixture: LeagueFixture, withdrawn: readonly string[] = []): Replay {
  const byName = [...fixture.teams].sort((a, b) => a.name.localeCompare(b.name, "de"));
  const teams: TeamData[] = fixture.teams.map((t) => ({
    id: t.id,
    name: t.name,
    shortName: null,
    startingRank: byName.findIndex((x) => x.id === t.id) + 1,
    averageRating: 0,
    ...(withdrawn.includes(t.id) ? { withdrawn: true } : {}),
  }));
  const scoreDifferences: MatchScoreDifference[] = [];
  const rounds: TeamRoundData[] = fixture.rounds.map((r) => ({
    roundNumber: r.round,
    scheduled: true,
    teamPairings: r.matches.map((m) => {
      if (m.away === null) {
        return { homeTeamId: m.home, awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] };
      }
      const boardPairings = m.boards.map(toBoard).filter((b): b is Board => b !== null);
      const { homeScore, awayScore } = calculateTeamMatchScore(boardPairings, new Set(), new Set());
      if (m.score && (m.score[0] !== homeScore || m.score[1] !== awayScore)) {
        scoreDifferences.push({ round: r.round, home: m.home, away: m.away, published: m.score, openPairing: [homeScore, awayScore] });
      }
      return { homeTeamId: m.home, awayTeamId: m.away, homeScore, awayScore, boardPairings };
    }),
  }));
  const settings: TeamTournamentSettings = {
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 0,
    matchPointsForBye: 0,
    boardCount: fixture.boards,
  };
  return { teams, rounds, settings, scoreDifferences };
}

/**
 * OpenPairing's final table of the fixture: match points, then `tiebreaks`;
 * with `strikeWithdrawnBelowPercent`, the struck matches left out as
 * `calculateTeamStandings` leaves them out (every round of a finished season
 * is completed).
 */
export function openPairingTable(
  fixture: LeagueFixture,
  tiebreaks: readonly ChainTiebreak[],
  withdrawn: readonly string[] = [],
  options: { strikeWithdrawnBelowPercent?: number } = {},
): TeamStandingsRow[] {
  return openPairingStandings(fixture, tiebreaks, withdrawn, options).rows;
}

/**
 * Each team's wins and matches as OpenPairing's context holds them (team id
 * → { wins, played }): the matches against an opponent the standings credit
 * to the team (`teamCreditsMatch`, the rule its match and board points
 * follow), won when they earned more match points than the opponent. A match
 * stored without a result (a 0–0 without boards) counts like any other.
 * OpenPairing shows no such column; this is what its tiebreaks read.
 */
export function teamRecords(ctx: TeamContext): Map<string, { wins: number; played: number }> {
  const out = new Map<string, { wins: number; played: number }>([...ctx.teams.keys()].map((id) => [id, { wins: 0, played: 0 }]));
  for (const round of ctx.rounds) {
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId === null) continue;
      for (const [self, opponent] of [
        [tp.homeTeamId, tp.awayTeamId],
        [tp.awayTeamId, tp.homeTeamId],
      ] as const) {
        if (!teamCreditsMatch(ctx.teams, ctx.creditCutoffs, self, tp, round.roundNumber)) continue;
        const v = out.get(self);
        if (!v) continue;
        v.played++;
        const mine = ctx.teamOpponents.get(self)?.find((o) => o.roundNumber === round.roundNumber && o.opponentId === opponent);
        const theirs = ctx.teamOpponents.get(opponent)?.find((o) => o.roundNumber === round.roundNumber && o.opponentId === self);
        if (mine && theirs && mine.matchPoints > theirs.matchPoints) v.wins++;
      }
    }
  }
  return out;
}

/** `openPairingTable` with the context it ranked and each team's record (`teamRecords`). */
export function openPairingStandings(
  fixture: LeagueFixture,
  tiebreaks: readonly ChainTiebreak[],
  withdrawn: readonly string[] = [],
  options: { strikeWithdrawnBelowPercent?: number } = {},
): { rows: TeamStandingsRow[]; ctx: TeamContext; records: Map<string, { wins: number; played: number }> } {
  const { teams, rounds, settings } = replay(fixture, withdrawn);
  const struckTeamIds = struckWithdrawnTeams(
    withdrawn,
    rounds.flatMap((r) => r.teamPairings.map((tp) => ({ ...tp, completed: true }))),
    options.strikeWithdrawnBelowPercent,
  );
  const ctx = buildTeamContext(teams, rounds, settings, undefined, { struckTeamIds });
  const configs = tiebreaks.map((tb) =>
    typeof tb === "string" ? { tiebreakType: tb } : { tiebreakType: tb.type, parameters: tb.parameters },
  );
  return { rows: rankTeamStandings(ctx, teams, configs).rows, ctx, records: teamRecords(ctx) };
}

/**
 * Every rank / match point / board point / match count that differs from the
 * published table (`records`: the match counts, `teamRecords`; absent = not
 * compared).
 */
export function diffAgainstTable(
  fixture: LeagueFixture,
  rows: readonly TeamStandingsRow[],
  records?: ReadonlyMap<string, { played: number }>,
): TableDifference[] {
  const out: TableDifference[] = [];
  for (const pub of fixture.table) {
    const row = rows.find((r) => r.teamId === pub.team);
    if (!row) throw new Error(`${fixture.id}: ${pub.team} missing from OpenPairing's table`);
    if (row.rank !== pub.rank) out.push({ team: pub.team, field: "rank", published: pub.rank, openPairing: row.rank });
    if (row.matchPoints !== pub.mp) out.push({ team: pub.team, field: "mp", published: pub.mp, openPairing: row.matchPoints });
    if (row.gamePoints !== pub.bp) out.push({ team: pub.team, field: "bp", published: pub.bp, openPairing: row.gamePoints });
    const played = records?.get(pub.team)?.played;
    if (records && played !== pub.played) out.push({ team: pub.team, field: "played", published: pub.played, openPairing: played ?? 0 });
  }
  return out;
}
