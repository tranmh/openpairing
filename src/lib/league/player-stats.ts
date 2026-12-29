/**
 * Player season statistics of a league (docs/plans/team-leagues.md, Phase 6):
 * per player — per division, per club across its teams, per season — the
 * games played at the board, the points, the percentage, the forfeits, the
 * boards played and the rating performance; and the lists built from them
 * (top scorers, best percentage overall, best per board).
 *
 * What counts (decisions, each named in the pages' footnote):
 *
 * - **Which boards**: the loader passes only the boards of the matches the
 *   division's PUBLIC table counts (`playedRoundsOf` with the public rule:
 *   a captain result the division does not release is held back, an open
 *   match of a round not completed is left out). Struck matches (SVW § 8 (2),
 *   `loadStruckTeamIds`) arrive marked `struck` and are left out too: the
 *   table does not count them either.
 * - **Points and percentage** count the games played at the board, scored
 *   with the effective result (`boardScoringResult`: the director's official
 *   score where set; a line with such a board is marked `official`).
 * - **Forfeits** are counted apart (won / lost / drawn), never in the games,
 *   points or percentage: a forfeit win is no game won at the board. A board
 *   facing an empty seat is a forfeit win of the seated player; nobody sat on
 *   the empty side, so nobody loses it.
 * - **Byes** (a bye board, a team bye — a league bye has no board rows at
 *   all) and open boards (NOT_PLAYED) count nowhere.
 * - **Appearances** = games at the board + forfeit wins (the player was there)
 *   + games played at the board that the director scored as a forfeit
 *   (`officialResult` a forfeit over a played result: the player sat there,
 *   review m6) — counted once each.
 * - **Rating performance** follows the DWZ rule (`src/lib/dwz/loader.ts`, the
 *   preview's rule): the games played at the board — the result as played,
 *   not the official score — against opponents with a rating; ARO + dp
 *   (FIDE Table 8.1.1, `getRatingDifference`), as `calculatePerformance`.
 *   No such game: no performance.
 *
 * A person is one line however many Player rows they have (a player in two
 * teams of a club: one row per division; a moved-out row of the post-start
 * move): the loader passes a `personKey` per row (`personKeys` below).
 *
 * Pure: no database access.
 */
import type { GameResult } from "@/generated/prisma/client";
import { getRatingDifference } from "@/lib/fide/fide-tables";
import { getScoreForBlack, getScoreForWhite } from "@/lib/tiebreak/score";
import { calculateBoardPerformanceFromData, type BoardPerformanceEntry } from "@/lib/tiebreak/board-performance";
import { isSamePerson } from "@/lib/event/moved-out";

/** A player on a board, as the statistics read it. */
export interface StatsPlayer {
  playerId: string;
  /** One key per person (`personKeys`). */
  personKey: string;
  name: string;
  title: string | null;
  /** The division's sorting rating (`getPlayerRating`); 0 = unrated. */
  rating: number;
  /** An erased person (`profileConsent` OPT_OUT): never on an aggregate list. */
  optedOut?: boolean;
}

export interface StatsTeamRef {
  id: string;
  name: string;
  tournamentId: string;
  clubId: string | null;
}

/** One board of a counted match. */
export interface StatsBoard {
  tournamentId: string;
  roundNumber: number;
  teamPairingId: string;
  boardNumber: number;
  /** The result as played. */
  result: GameResult;
  /** The director's official score (`BoardPairing.officialResult`). */
  officialResult: GameResult | null;
  white: StatsPlayer;
  /** null: an empty seat. */
  black: StatsPlayer | null;
  /** The teams the two seats belong to (`boardWhiteIsHome`). */
  whiteTeam: StatsTeamRef;
  blackTeam: StatsTeamRef | null;
  /** A struck match (SVW § 8 (2)): left out like the table leaves it out. */
  struck?: boolean;
}

export interface PlayerBoardSplit {
  board: number;
  games: number;
  points: number;
}

/** One person's statistics over a set of boards. */
export interface PlayerStatLine {
  personKey: string;
  playerIds: string[];
  name: string;
  title: string | null;
  /** The highest rating among the person's rows (they may differ by division). */
  rating: number;
  teams: StatsTeamRef[];
  /** Games at the board. */
  games: number;
  /** Points of the games at the board (effective result). */
  points: number;
  /** points / games × 100, rounded to one decimal; null without a game. */
  percentage: number | null;
  forfeitWins: number;
  forfeitLosses: number;
  forfeitDraws: number;
  /** Games at the board + forfeit wins. */
  appearances: number;
  /** The boards played (sorted), with games and points per board. */
  boards: PlayerBoardSplit[];
  /** Rating performance (DWZ rule); null without a game against a rated opponent. */
  performance: number | null;
  /** Games behind the performance (against a rated opponent). */
  ratedGames: number;
  /** A board of the line counts the director's official score. */
  official: boolean;
  optedOut: boolean;
}

const FORFEITS: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"]);
const NOT_COUNTED: ReadonlySet<GameResult> = new Set<GameResult>(["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE", "NOT_PLAYED"]);
const PLAYED: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN", "BLACK_WIN", "DRAW"]);

/** How a board counts for one of its seats. */
export type BoardKind = "game" | "forfeit" | "none";

/** The effective result of a board (the official score where set). */
export function effectiveResult(b: Pick<StatsBoard, "result" | "officialResult">): GameResult {
  return b.officialResult ?? b.result;
}

/** Whether a board counts as a game at the board, a forfeit, or not at all (byes, open boards, an empty seat's side). */
export function boardKind(b: Pick<StatsBoard, "result" | "officialResult" | "black">): BoardKind {
  const r = effectiveResult(b);
  if (NOT_COUNTED.has(r)) return "none";
  // A board facing an empty seat: nobody played; the seated player won by forfeit.
  if (b.black === null || FORFEITS.has(r)) return "forfeit";
  return PLAYED.has(r) ? "game" : "none";
}

interface Acc {
  line: PlayerStatLine;
  perfOpp: number;
  perfScore: number;
  boards: Map<number, PlayerBoardSplit>;
  teamIds: Set<string>;
  playerIds: Set<string>;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * The statistics of every person on `boards` (struck boards left out).
 * `teamIds`: only the seats of these teams count (a team's squad, a club's
 * players) — the opponents' seats are left out. Order: unspecified — use the
 * list builders.
 */
export function playerStatLines(boards: readonly StatsBoard[], opts: { teamIds?: ReadonlySet<string> } = {}): PlayerStatLine[] {
  const byPerson = new Map<string, Acc>();
  const accOf = (p: StatsPlayer, team: StatsTeamRef): Acc => {
    let acc = byPerson.get(p.personKey);
    if (!acc) {
      acc = {
        line: {
          personKey: p.personKey,
          playerIds: [],
          name: p.name,
          title: p.title,
          rating: p.rating,
          teams: [],
          games: 0,
          points: 0,
          percentage: null,
          forfeitWins: 0,
          forfeitLosses: 0,
          forfeitDraws: 0,
          appearances: 0,
          boards: [],
          performance: null,
          ratedGames: 0,
          official: false,
          optedOut: false,
        },
        perfOpp: 0,
        perfScore: 0,
        boards: new Map(),
        teamIds: new Set(),
        playerIds: new Set(),
      };
      byPerson.set(p.personKey, acc);
    }
    if (!acc.playerIds.has(p.playerId)) {
      acc.playerIds.add(p.playerId);
      acc.line.playerIds.push(p.playerId);
    }
    if (p.rating > acc.line.rating) acc.line.rating = p.rating;
    if (!acc.line.title && p.title) acc.line.title = p.title;
    if (p.optedOut) acc.line.optedOut = true;
    if (!acc.teamIds.has(team.id)) {
      acc.teamIds.add(team.id);
      acc.line.teams.push(team);
    }
    return acc;
  };

  for (const b of boards) {
    if (b.struck) continue;
    const kind = boardKind(b);
    if (kind === "none") continue;
    const eff = effectiveResult(b);
    const official = b.officialResult !== null && b.officialResult !== b.result;
    const seats: { me: StatsPlayer; team: StatsTeamRef; opp: StatsPlayer | null; white: boolean }[] = [
      { me: b.white, team: b.whiteTeam, opp: b.black, white: true },
    ];
    if (b.black && b.blackTeam) seats.push({ me: b.black, team: b.blackTeam, opp: b.white, white: false });
    for (const seat of seats) {
      if (opts.teamIds && !opts.teamIds.has(seat.team.id)) continue;
      const acc = accOf(seat.me, seat.team);
      const line = acc.line;
      const score = seat.white ? getScoreForWhite(eff) : getScoreForBlack(eff);
      if (official) line.official = true;
      // Performance: the game as played (DWZ rule) against a rated opponent —
      // also when an official score made it a forfeit for the table.
      if (seat.opp && seat.opp.rating > 0 && PLAYED.has(b.result)) {
        acc.perfOpp += seat.opp.rating;
        acc.perfScore += seat.white ? getScoreForWhite(b.result) : getScoreForBlack(b.result);
        line.ratedGames += 1;
      }
      if (kind === "forfeit") {
        if (score === 1) line.forfeitWins += 1;
        else if (score === 0) line.forfeitLosses += 1;
        else line.forfeitDraws += 1;
        // There: a forfeit win, or a game played at the board that an official score made a forfeit.
        if (score === 1 || (b.black !== null && PLAYED.has(b.result))) line.appearances += 1;
        continue;
      }
      line.games += 1;
      line.appearances += 1;
      line.points += score;
      const split = acc.boards.get(b.boardNumber) ?? { board: b.boardNumber, games: 0, points: 0 };
      split.games += 1;
      split.points += score;
      acc.boards.set(b.boardNumber, split);
    }
  }

  const out: PlayerStatLine[] = [];
  for (const acc of byPerson.values()) {
    const line = acc.line;
    line.percentage = line.games > 0 ? round1((line.points / line.games) * 100) : null;
    line.boards = [...acc.boards.values()].sort((a, b) => a.board - b.board);
    if (line.ratedGames > 0) {
      const aro = Math.floor(acc.perfOpp / line.ratedGames + 0.5);
      line.performance = aro + getRatingDifference(acc.perfScore / line.ratedGames);
    }
    out.push(line);
  }
  return out;
}

/**
 * The minimum games of the percentage lists: the division's setting
 * (`Tournament.leagueStatsMinGames`), else half the rounds the table counts,
 * rounded up (at least 1).
 */
export function statsMinGames(setting: number | null | undefined, roundsCounted: number): number {
  if (setting !== null && setting !== undefined && setting > 0) return setting;
  return Math.max(1, Math.ceil(roundsCounted / 2));
}

const byName = (a: PlayerStatLine, b: PlayerStatLine) => a.name.localeCompare(b.name, "de", { sensitivity: "base" });

/** Top scorers: most points at the board, then the higher percentage (fewer games), then the name. Erased people left out. */
export function topScorers(lines: readonly PlayerStatLine[]): PlayerStatLine[] {
  return lines
    .filter((l) => !l.optedOut && l.games > 0)
    .sort((a, b) => b.points - a.points || (b.percentage ?? 0) - (a.percentage ?? 0) || a.games - b.games || byName(a, b));
}

/** Best percentage overall: at least `minGames` games at the board; then the points, then the name. Erased people left out. */
export function bestPercentage(lines: readonly PlayerStatLine[], minGames: number): PlayerStatLine[] {
  return lines
    .filter((l) => !l.optedOut && l.games >= minGames)
    .sort((a, b) => (b.percentage ?? 0) - (a.percentage ?? 0) || b.points - a.points || byName(a, b));
}

/** A ranked list with shared ranks (equal on the list's keys share a rank). */
export function withRanks<T>(rows: readonly T[], same: (a: T, b: T) => boolean): (T & { rank: number })[] {
  const out: (T & { rank: number })[] = [];
  rows.forEach((row, i) => {
    const rank = i > 0 && same(rows[i - 1], row) ? out[i - 1].rank : i + 1;
    out.push({ ...row, rank });
  });
  return out;
}

export const sameTopScore = (a: PlayerStatLine, b: PlayerStatLine) => a.points === b.points && a.games === b.games;
export const samePercentage = (a: PlayerStatLine, b: PlayerStatLine) => a.percentage === b.percentage && a.points === b.points;

/** One board's best: the board-performance entry (src/lib/tiebreak/board-performance.ts) of a person. */
export interface BoardBestEntry extends BoardPerformanceEntry {
  personKey: string;
  title: string | null;
}

/**
 * The best per board (a division): `calculateBoardPerformanceFromData` over
 * the games at the board (forfeits, byes, open and struck boards left out,
 * the effective result scored), each board's entries with at least
 * `minGames` games on that board, by percentage, then points, then name.
 * Erased people left out. One person is one entry (review m6): the boards
 * are keyed by `personKey` (a person with two rows in the division — a
 * moved-out row — is not two entries); the entry's `playerId` is the
 * person's key row.
 */
export function bestPerBoard(
  boards: readonly StatsBoard[],
  boardCount: number,
  minGames: number,
): { board: number; entries: BoardBestEntry[] }[] {
  const games = boards.filter((b) => !b.struck && boardKind(b) === "game");
  const players = new Map<string, StatsPlayer>();
  for (const b of games) {
    for (const p of [b.white, b.black]) {
      if (!p) continue;
      const known = players.get(p.personKey);
      // One entry per person: erased if any row is, the highest rating.
      players.set(p.personKey, known ? { ...known, optedOut: known.optedOut || p.optedOut, rating: Math.max(known.rating, p.rating), title: known.title ?? p.title } : p);
    }
  }
  const rows = calculateBoardPerformanceFromData(
    games.map((b) => ({
      boardNumber: b.boardNumber,
      whitePlayerId: b.white.personKey,
      blackPlayerId: b.black?.personKey ?? null,
      result: effectiveResult(b),
      whitePlayerName: b.white.name,
      blackPlayerName: b.black?.name ?? null,
      whitePlayerRating: b.white.rating,
      blackPlayerRating: b.black?.rating ?? 0,
      // The seats' teams as the board recorded them: white's team as "home".
      homeTeamId: b.whiteTeam.id,
      homeTeamName: b.whiteTeam.name,
      awayTeamId: b.blackTeam?.id ?? null,
      awayTeamName: b.blackTeam?.name ?? null,
      whiteIsHome: true,
    })),
    boardCount,
  );
  return rows.map((row) => ({
    board: row.boardNumber,
    entries: row.entries
      .filter((e) => e.gamesPlayed >= minGames && !players.get(e.playerId)?.optedOut)
      .map((e) => {
        const p = players.get(e.playerId)!;
        return { ...e, personKey: p.personKey, title: p.title };
      })
      .sort(
        (a, b) =>
          b.score / b.gamesPlayed - a.score / a.gamesPlayed ||
          b.score - a.score ||
          a.playerName.localeCompare(b.playerName, "de", { sensitivity: "base" }),
      ),
  }));
}

/** The identity columns `personKeys` compares (server-side only, never in an answer). */
export interface PersonRow {
  id: string;
  name: string;
  squadEntryId?: string | null;
  birthDate?: Date | null;
  userId?: string | null;
  fideId?: string | null;
  nationalId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  email?: string | null;
}

const normName = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * One key per person among Player rows (of several divisions): rows
 * materialised from the same squad entry (`Player.squadEntryId`) are one
 * person; otherwise `isSamePerson` (src/lib/event/moved-out.ts: the strong
 * ids, else account / e-mail with the same name) decides — the rule the
 * event's moved-out rows follow. Rows are compared only within a bucket of a
 * shared strong id or name (every pair `isSamePerson` can join shares one),
 * so a season of thousands of rows is not compared pairwise. Pure.
 */
export function personKeys(rows: readonly PersonRow[]): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let cur = id;
    while (parent.get(cur) !== cur) cur = parent.get(cur)!;
    // Path compression.
    let walk = id;
    while (parent.get(walk) !== cur) {
      const next = parent.get(walk)!;
      parent.set(walk, cur);
      walk = next;
    }
    return cur;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  for (const r of rows) parent.set(r.id, r.id);

  const buckets = new Map<string, PersonRow[]>();
  const add = (key: string, r: PersonRow) => {
    const list = buckets.get(key);
    if (list) list.push(r);
    else buckets.set(key, [r]);
  };
  for (const r of rows) {
    if (r.squadEntryId) add(`squad:${r.squadEntryId}`, r);
    if (r.fideId?.trim()) add(`fide:${r.fideId.trim()}`, r);
    if (r.nationalId?.trim()) add(`nat:${r.nationalId.trim()}`, r);
    if (r.pkz?.trim() && r.dwzIndex != null) add(`dsb:${r.pkz.trim()}-${r.dwzIndex}`, r);
    if (normName(r.name)) add(`name:${normName(r.name)}`, r);
  }
  for (const [key, list] of buckets) {
    if (list.length < 2) continue;
    if (key.startsWith("squad:")) {
      for (const r of list.slice(1)) union(list[0].id, r.id);
      continue;
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (find(list[i].id) === find(list[j].id)) continue;
        if (isSamePerson(list[i], list[j])) union(list[i].id, list[j].id);
      }
    }
  }
  const out = new Map<string, string>();
  for (const r of rows) out.set(r.id, find(r.id));
  return out;
}
