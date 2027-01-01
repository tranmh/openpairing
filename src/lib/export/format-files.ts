/**
 * One TRF16 file per format played (docs/plans/match-formats.md, "Evaluation
 * files"): a tournament with rapid and blitz games gives a rapid file and a
 * blitz file, each with the normal, unweighted results of its own games.
 *
 * - A TRF16 line has one opponent per round, so every game of a match is a
 *   round of its own: two blitz games are a blitz file of two rounds.
 * - Left out: games not played at the board (forfeits, byes, open games), every
 *   tiebreak game (rapid and blitz playoffs and the Armageddon), and — unless
 *   the arbiter says FIDE waived the rule — games played after the match was
 *   won (FIDE Rating Regulations 6.2, Rapid and Blitz Rating Regulations 5.1).
 *
 * Pure.
 */
import type { GameResult, TimeControlType } from "@/generated/prisma/client";
import { expandEncounter } from "@/lib/encounter/single-games";
import { MATCH_FORMATS, roundPoints, weightOf, type GameSectionFields } from "@/lib/match-format/sections";
import { gameResultToBlackScore, gameResultToScore } from "@/lib/pairing/converter";
import { findTrfMissingData, type TrfMissingDataReport } from "./trf-missing-data";
import { buildTrfExport, type TrfPlayer, type TrfRound, type TrfTournamentData } from "./trf-export";

interface FormatRow extends Partial<GameSectionFields> {
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
  encounterResults?: unknown;
}

/** A finished round as `FORMAT_ROUNDS` loads it. */
export interface FormatRound {
  roundNumber: number;
  koTiebreakStage: string | null;
  koBracketType: string | null;
  pairings: readonly FormatRow[];
  teamPairings: readonly (Partial<GameSectionFields> & {
    koMatchNumber: number | null;
    boardPairings: readonly { whitePlayerId: string; blackPlayerId: string | null; result: GameResult; withdrawalForfeit?: boolean }[];
  })[];
}

/** One rated game. `game`: its number within the match, which orders the rounds of a file. */
export interface FormatGame {
  format: TimeControlType;
  timeControl: string | null;
  roundNumber: number;
  game: number;
  whitePlayerId: string;
  blackPlayerId: string;
  result: GameResult;
  /** Played although the match was won already. */
  afterDecision: boolean;
}

/** Results of a game played at the board; nothing else is rated. */
const PLAYED: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN", "BLACK_WIN", "DRAW"]);

/** Whether any game was played in sections: only then are there files per format. */
export function hasFormatGames(rounds: readonly Pick<FormatRound, "pairings" | "teamPairings">[]): boolean {
  return rounds.some((r) => r.teamPairings.some((t) => t.gameFormat) || r.pairings.some((p) => p.gameFormat || expandEncounter(p).some((g) => (g as FormatRow).gameFormat)));
}

/** Every rated game of the rounds, in play order. */
export function formatGames(rounds: readonly FormatRound[], ownFormat: TimeControlType): FormatGame[] {
  const games: FormatGame[] = [];
  const push = (row: FormatRow, roundNumber: number, game: number, afterDecision: boolean) => {
    if (row.blackPlayerId === null || !PLAYED.has(row.result)) return;
    games.push({
      format: row.gameFormat ?? ownFormat,
      timeControl: row.gameTimeControl ?? null,
      roundNumber,
      game,
      whitePlayerId: row.whitePlayerId,
      blackPlayerId: row.blackPlayerId,
      result: row.result,
      afterDecision,
    });
  };
  for (const round of [...rounds].sort((a, b) => a.roundNumber - b.roundNumber)) {
    if (round.koTiebreakStage !== null) continue;
    for (const match of matchesOf(round)) {
      const decided = decidedAt(match);
      match.forEach((row, i) => push(row, round.roundNumber, i + 1, decided !== null && i >= decided));
    }
    for (const t of round.teamPairings) {
      for (const b of t.boardPairings) {
        push({ ...b, gameFormat: t.gameFormat, gameTimeControl: t.gameTimeControl }, round.roundNumber, t.koMatchNumber ?? 1, false);
      }
    }
  }
  return games;
}

/** The games of each match of a round, game 1 first. An open game keeps its place. */
function matchesOf(round: FormatRound): FormatRow[][] {
  const matches = new Map<string, FormatRow[]>();
  const single: FormatRow[][] = [];
  for (const p of round.pairings) {
    if (p.encounterResults != null) single.push(expandEncounter(p));
    else if (round.koBracketType === null || p.koBracketSlot == null) single.push([p]);
    else {
      const key = String(p.koBracketSlot);
      matches.set(key, [...(matches.get(key) ?? []), p]);
    }
  }
  return [...[...matches.values()].map((m) => m.sort((a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1))), ...single];
}

/** After how many games the match is won for good, by the weighted points still to get; null = never. */
function decidedAt(match: readonly FormatRow[]): number | null {
  if (match.length < 2) return null;
  const first = match[0].whitePlayerId;
  let lead = 0;
  let left = match.reduce((n, g) => n + weightOf(g), 0);
  for (const [i, g] of match.entries()) {
    const white = gameResultToScore(g.result);
    const black = g.blackPlayerId === null ? 0 : gameResultToBlackScore(g.result);
    lead += (g.whitePlayerId === first ? white - black : black - white) * weightOf(g);
    left -= weightOf(g);
    if (roundPoints(Math.abs(lead) - left) > 0) return i + 1;
  }
  return null;
}

/** One game of every match per round, the rounds of the tournament one after the other. */
function toTrfRounds(games: readonly FormatGame[]): TrfRound[] {
  const rounds = new Map<string, FormatGame[]>();
  for (const g of games) {
    const key = `${g.roundNumber}:${g.game}`;
    rounds.set(key, [...(rounds.get(key) ?? []), g]);
  }
  return [...rounds.values()]
    .sort(([a], [b]) => a.roundNumber - b.roundNumber || a.game - b.game)
    .map((round, i) => ({
      roundNumber: i + 1,
      pairings: round.map(({ whitePlayerId, blackPlayerId, result }) => ({ whitePlayerId, blackPlayerId, result })),
    }));
}

export interface FormatFile {
  format: TimeControlType;
  fileName: string;
  games: number;
  rounds: number;
  content: string;
  missing: TrfMissingDataReport;
  /** Players without a rating of this format: FIDE does not rate a match with one. */
  unrated: string[];
}

export interface FormatFilesInput {
  tournament: Omit<TrfTournamentData, "rounds" | "timeControl"> & { timeControl: string | null; timeControlType: TimeControlType; ratedFide: boolean };
  /** `ratingInternational` is overwritten by the format's rating. */
  players: readonly TrfPlayer[];
  rounds: readonly FormatRound[];
  /** The FIDE rating of a format by player; 0 = none. */
  ratingOf: (playerId: string, format: TimeControlType) => number;
  /** FIDE waived the rule on games after the decision. */
  includeAfterDecision: boolean;
}

/** The files, classical first, and how many games after a decision were left out. */
export function buildFormatFiles(input: FormatFilesInput): { files: FormatFile[]; afterDecision: number } {
  const all = formatGames(input.rounds, input.tournament.timeControlType);
  const kept = input.includeAfterDecision ? all : all.filter((g) => !g.afterDecision);
  const files = MATCH_FORMATS.flatMap((format): FormatFile[] => {
    const games = kept.filter((g) => g.format === format);
    if (games.length === 0) return [];
    const ids = new Set(games.flatMap((g) => [g.whitePlayerId, g.blackPlayerId]));
    const players = input.players
      .filter((p) => ids.has(p.id))
      // Only who played a game of the format; active or not no longer matters.
      .map((p) => ({ ...p, active: true, ratingInternational: input.ratingOf(p.id, format) }));
    const rounds = toTrfRounds(games);
    const times = [...new Set(games.map((g) => g.timeControl ?? input.tournament.timeControl).filter((t): t is string => !!t))];
    return [{
      format,
      fileName: `${fileStem(input.tournament.name)}_${FORMAT_FILE_NAMES[format]}.trf`,
      games: games.length,
      rounds: rounds.length,
      content: buildTrfExport(
        {
          ...input.tournament,
          type: undefined,
          tournamentType: "Individual: Match games",
          name: `${input.tournament.name} - ${FORMAT_FILE_NAMES[format]}`,
          timeControl: times.join(", ") || null,
          rounds: rounds.length,
        },
        players,
        rounds,
      ),
      missing: findTrfMissingData(players, rounds, { fideRated: true }),
      unrated: players.filter((p) => p.ratingInternational <= 0).map((p) => p.name),
    }];
  });
  return { files, afterDecision: all.filter((g) => g.afterDecision).length };
}

const FORMAT_FILE_NAMES: Record<TimeControlType, string> = { STANDARD: "Klassisch", RAPID: "Rapid", BLITZ: "Blitz" };

/** The tournament's name as a file name: letters, digits and hyphens. */
export function fileStem(name: string): string {
  const plain = name
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return plain || "Turnier";
}
