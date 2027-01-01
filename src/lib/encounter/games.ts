/**
 * The games of an encounter: its state (running score, over or not, which
 * games are no longer needed), the entry of one game, its outcome.
 *
 * Every single result is read from the side of the row's white player —
 * WHITE_WIN = the player named first won —, whatever colour they had in that
 * game (`expandEncounter` in ./single-games.ts gives the actual colours).
 */
import type { GameResult } from "@/generated/prisma/client";
import { gameSectionFields, roundPoints, type GameSectionFields, type MatchSection } from "@/lib/match-format/sections";
import { gameWeights, type EncounterConfig } from "./config";

/** What a single game can be entered as. */
export const ENCOUNTER_GAME_RESULTS = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "NOT_PLAYED",
] as const satisfies readonly GameResult[];

const VALID: ReadonlySet<unknown> = new Set(ENCOUNTER_GAME_RESULTS);
const WHITE_WINS: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN", "WHITE_WIN_FORFEIT"]);
const BLACK_WINS: ReadonlySet<GameResult> = new Set<GameResult>(["BLACK_WIN", "BLACK_WIN_FORFEIT"]);
const DRAWS: ReadonlySet<GameResult> = new Set<GameResult>(["DRAW", "DRAW_FORFEIT"]);
const AT_THE_BOARD: ReadonlySet<GameResult> = new Set<GameResult>(["WHITE_WIN", "BLACK_WIN", "DRAW"]);

/** Results that name a winner: the only ones without draws. */
export function hasWinner(result: GameResult): boolean {
  return WHITE_WINS.has(result) || BLACK_WINS.has(result);
}

/**
 * One stored game: its result, or — in an encounter with sections — the result
 * with its format, time control and weight, so every list reads the score from
 * the row alone.
 */
export type StoredGame = GameResult | { r: GameResult; f: MatchSection["format"]; t: string; w: number };

type StoredSection = Exclude<StoredGame, string>;

function storedSection(value: unknown): StoredSection | null {
  return typeof value === "object" && value !== null && "r" in value ? (value as StoredSection) : null;
}

/** The stored games (`Pairing.encounterResults`); null when none is stored. */
export function parseEncounterResults(value: unknown): GameResult[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  return value.map((v) => {
    const result = storedSection(v)?.r ?? v;
    return VALID.has(result) ? (result as GameResult) : "NOT_PLAYED";
  });
}

/** What the stored games carry of their sections, game 1 first; empty for an encounter without sections. */
export function encounterGameFormats(value: unknown): GameSectionFields[] {
  if (!Array.isArray(value)) return [];
  const sections = value.map(storedSection);
  if (!sections.some((s) => s !== null)) return [];
  return sections.map((s) => ({ gameFormat: s?.f ?? null, gameTimeControl: s?.t ?? null, gameWeight: s?.w ?? null }));
}

/** The games as they are stored. */
export function storeEncounterGames(games: readonly GameResult[], sections: MatchSection[] | undefined): StoredGame[] {
  if (!sections) return [...games];
  return games.map((r, i) => {
    const s = gameSectionFields(sections, i + 1);
    return s.gameFormat ? { r, f: s.gameFormat, t: s.gameTimeControl!, w: s.gameWeight! } : r;
  });
}

/** Won, drawn and lost from the row's white player's side, every game with its weight. */
export function weighGames(games: readonly GameResult[], weights: readonly number[]): { won: number; drawn: number; lost: number; both: number } {
  const sum = (pick: (g: GameResult) => boolean) => roundPoints(games.reduce((n, g, i) => n + (pick(g) ? (weights[i] ?? 1) : 0), 0));
  return {
    won: sum((g) => WHITE_WINS.has(g)),
    drawn: sum((g) => DRAWS.has(g)),
    lost: sum((g) => BLACK_WINS.has(g)),
    // A double forfeit is lost by both.
    both: sum((g) => g === "DOUBLE_FORFEIT"),
  };
}

/** Whether a game of the encounter is entered (the encounter may still be open). */
export function hasEncounterGames(row: { encounterResults?: unknown }): boolean {
  return parseEncounterResults(row.encounterResults)?.some((r) => r !== "NOT_PLAYED") ?? false;
}

/** Games won, drawn and lost from the row's white player's side. */
export function countGames(games: readonly GameResult[]): { won: number; drawn: number; lost: number } {
  return {
    won: games.filter((g) => WHITE_WINS.has(g)).length,
    drawn: games.filter((g) => DRAWS.has(g)).length,
    lost: games.filter((g) => BLACK_WINS.has(g)).length,
  };
}

export interface EncounterState {
  /** One entry per game of the encounter (`config.games`), NOT_PLAYED = open. */
  games: GameResult[];
  /** The running score, 1 / ½ / 0 per game times its weight ("2 : 1"). */
  score: { white: number; black: number };
  /** Nothing more to play. */
  finished: boolean;
  /** Best of N: open games that are not needed any more. Index 0 = game 1. */
  notNeeded: boolean[];
  /** What `Pairing.result` holds: the outcome, NOT_PLAYED while open. */
  result: GameResult;
}

/** The number of games after which a best-of is over, null while it is open. */
function decidedAfter(games: readonly GameResult[], weights: readonly number[]): number | null {
  let lead = 0;
  let remaining = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < games.length; i++) {
    if (games[i] === "NOT_PLAYED") return null;
    if (WHITE_WINS.has(games[i])) lead += weights[i];
    if (BLACK_WINS.has(games[i])) lead -= weights[i];
    remaining -= weights[i];
    if (roundPoints(Math.abs(lead) - remaining) > 0) return i + 1;
  }
  return games.length;
}

/**
 * The outcome of a finished encounter as one GameResult: who has more points.
 * An encounter without a single game at the board is a forfeit (both sides'
 * when no game has a winner or a drawn point), so the colour, rematch and
 * tiebreak rules of a forfeit apply to it.
 */
function outcomeOf(games: readonly GameResult[], weights: readonly number[]): GameResult {
  const { won, drawn, lost } = weighGames(games, weights);
  const atTheBoard = games.some((g) => AT_THE_BOARD.has(g));
  if (won > lost) return atTheBoard ? "WHITE_WIN" : "WHITE_WIN_FORFEIT";
  if (lost > won) return atTheBoard ? "BLACK_WIN" : "BLACK_WIN_FORFEIT";
  if (atTheBoard) return "DRAW";
  return won + drawn === 0 ? "DOUBLE_FORFEIT" : "DRAW_FORFEIT";
}

/** The state of an encounter from its stored games. */
export function encounterState(stored: unknown, config: Pick<EncounterConfig, "games" | "mode" | "sections">): EncounterState {
  const parsed = parseEncounterResults(stored) ?? [];
  const games: GameResult[] = Array.from({ length: config.games }, (_, i) => parsed[i] ?? "NOT_PLAYED");
  const weights = gameWeights(config);
  const { won, drawn, lost } = weighGames(games, weights);
  const over = config.mode === "BEST_OF" ? decidedAfter(games, weights) : games.includes("NOT_PLAYED") ? null : games.length;
  return {
    games,
    score: { white: roundPoints(won + drawn / 2), black: roundPoints(lost + drawn / 2) },
    finished: over !== null,
    notNeeded: games.map((g, i) => over !== null && i >= over && g === "NOT_PLAYED"),
    result: over === null ? "NOT_PLAYED" : outcomeOf(games.slice(0, over), weights),
  };
}

/** Why a game entry is refused: a `tournamentApi` key and its params. */
export type EncounterEntryError =
  | { code: "encounterGameOutOfRange"; params: { game: number; games: number } }
  | { code: "encounterDrawNotAllowed"; params?: undefined }
  | { code: "encounterGameNotNeeded"; params: { game: number } }
  | { code: "encounterPreviousGameOpen"; params: { game: number } }
  | { code: "encounterClearLaterGames"; params: { game: number } };

/**
 * Enter, correct or clear (NOT_PLAYED) one game. `game` counts from 1.
 *
 * With a fixed number of games they may be entered in any order. A best-of is
 * entered in order, because the games before decide whether a game is played
 * at all: a game after the decision is refused, and so is a correction that
 * would end the encounter before a game already entered — the arbiter clears
 * that game first, nothing is dropped silently.
 */
export function enterEncounterGame(
  stored: unknown,
  game: number,
  result: GameResult,
  config: EncounterConfig,
): { ok: true; state: EncounterState; results: StoredGame[] | null } | { ok: false; error: EncounterEntryError } {
  if (!Number.isInteger(game) || game < 1 || game > config.games) {
    return { ok: false, error: { code: "encounterGameOutOfRange", params: { game, games: config.games } } };
  }
  if (!config.drawsAllowed && result !== "NOT_PLAYED" && !hasWinner(result)) {
    return { ok: false, error: { code: "encounterDrawNotAllowed" } };
  }
  const before = encounterState(stored, config);
  if (before.notNeeded[game - 1] && result !== "NOT_PLAYED") {
    return { ok: false, error: { code: "encounterGameNotNeeded", params: { game } } };
  }
  const games = [...before.games];
  games[game - 1] = result;
  if (config.mode === "BEST_OF") {
    const firstOpen = games.indexOf("NOT_PLAYED");
    const over = decidedAfter(games, gameWeights(config)) ?? firstOpen;
    const lastEntered = games.findLastIndex((g) => g !== "NOT_PLAYED");
    if (lastEntered >= over) {
      return lastEntered === game - 1
        ? { ok: false, error: { code: "encounterPreviousGameOpen", params: { game: firstOpen + 1 } } }
        : { ok: false, error: { code: "encounterClearLaterGames", params: { game: lastEntered + 1 } } };
    }
  }
  return {
    ok: true,
    state: encounterState(games, config),
    results: games.every((g) => g === "NOT_PLAYED") ? null : storeEncounterGames(games, config.sections),
  };
}

/**
 * Finish an open encounter: `result` for every game still needed (a stuck
 * round forced complete). A best-of stops as soon as it is decided.
 */
export function fillEncounter(stored: unknown, result: GameResult, config: EncounterConfig): StoredGame[] {
  const games = encounterState(stored, config).games;
  for (let i = 0; i < games.length; i++) {
    if (games[i] !== "NOT_PLAYED") continue;
    if (encounterState(games, config).finished) break;
    games[i] = result;
  }
  return storeEncounterGames(games, config.sections);
}
