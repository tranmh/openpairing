// src/lib/dwz/official/evaluate-tournament.ts
//
// The DWZ engine test of one tournament: tournament rows → the input of the
// engine ported from portal64godwz (`OfficialPlayerGameData[]`) → one report
// row per player, with the DWZ preview's result beside it for comparison.
// Pure; read-only — nothing here is persisted (no `ratingNew`), and the DWZ
// preview (`src/lib/dwz/calculator.ts`) stays what the player pages show.
//
// UNVERIFIED: the port reproduces the legacy Go engine (go-parity.test.ts),
// but nothing establishes that the Go engine is the DSB's evaluation. Its
// parity fixtures cover Botwinnik only for an unrated newcomer and Aljechin
// only for one rated player; for rated players Botwinnik iterates to a
// performance rating (5/5 against five 1800s → 3099) and Aljechin damps the
// change strongly (3/5 → +3). The probability table is a generated logistic
// approximation (lookup-table.ts). Hence a SUPER_ADMIN-only, experimental
// report (docs/plans/open-issues-after-refactoring.md A19), characterization
// tests, and the preview column.
//
// Which games count — the preview loader's rule (`src/lib/dwz/loader.ts`):
// forfeits (`isForfeit`) and byes (a bye result or no black player) are left
// out; a game without a result (`NOT_PLAYED`) is left out too. Which rounds
// count — the DWZ XML export's (`src/lib/dwz/rated-games.ts`): completed
// rounds, every stage, no KO tiebreak sub-round (the preview loader counts
// those; open issue A19).
import type { GameResult } from "@/generated/prisma/client";
import { resolveStartRating } from "@/lib/pairing/rating-snapshot";
import { getPlayerScore, isForfeit } from "@/lib/tiebreak/score";
import type { DwzRatedGame } from "@/lib/dwz/rated-games";
import { ageFromBirthDate } from "@/lib/dwz/age";
import { computeDwzSnapshot } from "@/lib/dwz/calculator";
import { aljechinCalculate, createAljechinCalculator } from "./aljechin";
import { botwinnikCalculate, createBotwinnikCalculator } from "./botwinnik";
import { buildOfficialLookupTable, getOfficialProbability } from "./lookup-table";
import {
  calculateOfficialPerformanceRating,
  OfficialPerformanceRatingError,
} from "./performance";
import {
  createOfficialPlayerGameData,
  type OfficialGameData,
  type OfficialPlayerGameData,
  type OfficialRatingLookupTable,
} from "./types";

export const OFFICIAL_DWZ_ALGORITHMS = ["botwinnik", "aljechin"] as const;
export type OfficialDwzAlgorithm = (typeof OFFICIAL_DWZ_ALGORITHMS)[number];
export const DEFAULT_OFFICIAL_DWZ_ALGORITHM: OfficialDwzAlgorithm = "botwinnik";

/** `?algorithm=`: one of the two algorithms, anything else the default. */
export function parseOfficialDwzAlgorithm(raw: unknown): OfficialDwzAlgorithm {
  return typeof raw === "string" &&
    (OFFICIAL_DWZ_ALGORITHMS as readonly string[]).includes(raw)
    ? (raw as OfficialDwzAlgorithm)
    : DEFAULT_OFFICIAL_DWZ_ALGORITHM;
}

/**
 * Minimum games against rated opponents for a first rating (stage 1 of each
 * engine): Botwinnik 5, Aljechin 4.
 */
export const OFFICIAL_FIRST_RATING_MIN_GAMES: Record<OfficialDwzAlgorithm, number> = {
  botwinnik: 5,
  aljechin: 4,
};

export interface OfficialDwzPlayerInput {
  id: string;
  name: string;
  ratingNational: number;
  ratingNationalAtStart: number | null;
  dwzIndex: number | null;
  birthDate: Date | null;
}

export interface OfficialDwzInput {
  /**
   * The date the age is taken at — the preview's: the tournament's first day,
   * else today (`officialDwzReferenceDate` in load.ts). Only the preview column
   * uses the age (the engine computes a J coefficient from it but never uses it).
   */
  referenceDate: Date;
  players: readonly OfficialDwzPlayerInput[];
  games: readonly DwzRatedGame[];
}

/**
 * Why a player has no new rating:
 *  - `unratedNoFirstRating`: unrated, and fewer rated opponents than the
 *    algorithm needs for a first rating, or no point against them (the
 *    engine's `isIgnored`);
 *  - `noRatedOpponent`: rated, but no counted game against a rated opponent
 *    (the engine would floor such a player to 100; the report shows nothing).
 */
export type OfficialDwzReason = "unratedNoFirstRating" | "noRatedOpponent";

export interface OfficialDwzRow {
  playerId: string;
  name: string;
  /** The start-of-tournament DWZ; 0 = unrated. */
  oldRating: number;
  oldIndex: number | null;
  /** The engine's result (unverified); null with a `reason`. */
  newRating: number | null;
  points: number;
  /**
   * The score expected at the OLD rating against the rated opponents met
   * (the engine's table); null for an unrated player.
   */
  expected: number | null;
  /**
   * Games the engine counted (Botwinnik also counts unrated opponents who got
   * a first rating); for a player with a `reason`, the counted games.
   */
  games: number;
  /** The engine's performance (average rated opponent ± PE); null without a rated opponent. */
  performance: number | null;
  ignored: boolean;
  reason: OfficialDwzReason | null;
  /**
   * The DWZ preview's new rating on the same counted games (old rating and
   * index, age at the reference date); null when the preview gives none (an
   * unrated player below five rated games).
   */
  previewNewRating: number | null;
  /** No birth date: the preview counts an adult. */
  birthDateMissing: boolean;
}

export interface OfficialDwzEvaluation {
  algorithm: OfficialDwzAlgorithm;
  rows: OfficialDwzRow[];
}

/** The engine's age without a birth date: an adult's (it only feeds the unused J). */
const ADULT_AGE = 99;

let lookupTable: OfficialRatingLookupTable | null = null;
function table(): OfficialRatingLookupTable {
  lookupTable ??= buildOfficialLookupTable();
  return lookupTable;
}

/**
 * Runs one algorithm on a CLONE of `players` (the engine mutates its input)
 * and returns the evaluated clone.
 */
export function runOfficialEvaluation(
  players: readonly OfficialPlayerGameData[],
  algorithm: OfficialDwzAlgorithm,
): OfficialPlayerGameData[] {
  const clone = players.map((p) => ({ ...p, games: p.games.map((g) => ({ ...g })) }));
  if (algorithm === "aljechin") {
    aljechinCalculate(createAljechinCalculator(table()), clone);
  } else {
    botwinnikCalculate(createBotwinnikCalculator(table()), clone);
  }
  return clone;
}

function isByeGame(game: DwzRatedGame): boolean {
  return (
    game.blackPlayerId === null ||
    game.result === "BYE" ||
    game.result === "HALF_POINT_BYE" ||
    game.result === "ZERO_POINT_BYE"
  );
}

function counts(result: GameResult): boolean {
  return result !== "NOT_PLAYED" && !isForfeit(result);
}

export function evaluateOfficialDwz(
  input: OfficialDwzInput,
  algorithm: OfficialDwzAlgorithm,
): OfficialDwzEvaluation {
  // The engine keys players by number: position in the player list, from 1.
  const numberOf = new Map<string, number>();
  const ratingOf = new Map<string, number>();
  input.players.forEach((p, i) => {
    numberOf.set(p.id, i + 1);
    ratingOf.set(p.id, resolveStartRating(p.ratingNationalAtStart, p.ratingNational));
  });

  const cards = new Map<string, OfficialGameData[]>();
  for (const game of input.games) {
    if (isByeGame(game) || !counts(game.result)) continue;
    const black = game.blackPlayerId as string;
    if (!numberOf.has(game.whitePlayerId) || !numberOf.has(black)) continue;
    for (const [self, opponent, isWhite] of [
      [game.whitePlayerId, black, true],
      [black, game.whitePlayerId, false],
    ] as const) {
      const card = cards.get(self) ?? [];
      card.push({
        opponentId: numberOf.get(opponent)!,
        opponentRating: ratingOf.get(opponent) ?? 0,
        result: getPlayerScore(game.result, isWhite),
      });
      cards.set(self, card);
    }
  }

  const evaluated = input.players.filter((p) => cards.has(p.id));
  const ageOf = new Map(
    evaluated.map((p) => [p.id, ageFromBirthDate(p.birthDate, input.referenceDate)]),
  );
  const engineInput = evaluated.map((p) =>
    createOfficialPlayerGameData({
      id: numberOf.get(p.id)!,
      oldRating: ratingOf.get(p.id) ?? 0,
      age: ageOf.get(p.id) ?? ADULT_AGE,
      games: cards.get(p.id)!,
    }),
  );
  const result = runOfficialEvaluation(engineInput, algorithm);

  const rows = evaluated.map((p, i): OfficialDwzRow => {
    const out = result[i];
    const reason: OfficialDwzReason | null = out.isIgnored
      ? "unratedNoFirstRating"
      : out.gamesCount === 0
        ? "noRatedOpponent"
        : null;
    return {
      playerId: p.id,
      name: p.name,
      oldRating: out.oldRating,
      oldIndex: out.oldRating > 0 ? p.dwzIndex : null,
      newRating: reason ? null : out.newRating,
      // Without an evaluation the engine leaves score and count at 0: show the
      // counted games instead.
      points: reason ? sumPoints(out.games) : out.points,
      expected: expectedAtOldRating(out.oldRating, out.games),
      games: reason ? out.games.length : out.gamesCount,
      performance: performanceOf(out.games),
      ignored: out.isIgnored,
      reason,
      previewNewRating: previewNewRating(
        out.oldRating,
        p.dwzIndex ?? 0,
        ageOf.get(p.id) ?? null,
        out.games,
      ),
      birthDateMissing: p.birthDate === null,
    };
  });
  return { algorithm, rows };
}

/** Σ P(old − opponent) over the rated opponents; null for an unrated player. */
function expectedAtOldRating(
  oldRating: number,
  games: readonly OfficialGameData[],
): number | null {
  if (oldRating <= 0) return null;
  return games
    .filter((g) => g.opponentRating > 0)
    .reduce((sum, g) => sum + getOfficialProbability(table(), oldRating - g.opponentRating), 0);
}

/** The DWZ preview (calculator.ts) on the counted games. */
function previewNewRating(
  oldRating: number,
  oldIndex: number,
  age: number | null,
  games: readonly OfficialGameData[],
): number | null {
  const snapshot = computeDwzSnapshot({
    ratingOld: oldRating,
    indexOld: oldIndex,
    age,
    games: games.map((g, i) => ({
      opponentRating: g.opponentRating,
      score: g.result,
      isForfeit: false,
      isBye: false,
      roundNumber: i + 1,
    })),
  });
  return snapshot.insufficient ? null : snapshot.ratingNew;
}

function sumPoints(games: readonly OfficialGameData[]): number {
  return games.reduce((sum, g) => sum + g.result, 0);
}

function performanceOf(games: OfficialGameData[]): number | null {
  try {
    return calculateOfficialPerformanceRating(games, table());
  } catch (error) {
    if (error instanceof OfficialPerformanceRatingError) return null;
    throw error;
  }
}
