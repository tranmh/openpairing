// src/lib/__tests__/score-equivalence.test.ts
import { describe, test, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Score-mapping and score-formatting equivalence table
 * (docs/plans/maintainability-refactoring.md, Issue 3, step C0 → C6).
 *
 * Every result→points mapping and every "5 / 4.5" score formatter in the code
 * base, pinned side by side over every `GameResult` value × colour (and over
 * 0..20 in half steps for the formatters). The expectations are written out as
 * literal tables: where two helpers differ, both actual values are asserted.
 * This documents which merges in C6 are safe (identical tables) and which are
 * not (differing rows, marked DIFFERS below).
 *
 * Private helpers are reached through the exported function that uses them
 * (TRF points column, DWZ XML, profile games) or — for unexported helpers in
 * client components — by evaluating the helper's own source text, so a later
 * merge is checked against exactly what ships today.
 */

vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
const findPlayersForProfileKey = vi.fn();
const loadPlayerDwzHistory = vi.fn();
vi.mock("@/lib/profile/aggregate", () => ({
  findPlayersForProfileKey: (...a: unknown[]) => findPlayersForProfileKey(...a),
}));
vi.mock("@/lib/dwz/loader", () => ({
  loadPlayerDwzHistory: (...a: unknown[]) => loadPlayerDwzHistory(...a),
}));

import type { GameResult } from "@/generated/prisma/client";
import { gameResultToScore, gameResultToBlackScore } from "@/lib/pairing/converter";
import { getScoreForWhite, getScoreForBlack } from "@/lib/tiebreak/score";
import { buildTrfExport } from "@/lib/export/trf-export";
import { buildDwzExport, DwzExportValidationError } from "@/lib/export/dwz-export";
import { loadProfileData } from "@/lib/profile/load-profile-data";
import { formatPoints } from "@/lib/public/pairing-points";
import { formatScore, formatResult } from "@/lib/reports/format";
import { RESULT_DISPLAY as PAIRING_RESULT_DISPLAY, getResultLabel } from "@/lib/pairing/result-display";

const RESULTS: GameResult[] = [
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
  "WHITE_WIN_FORFEIT",
  "BLACK_WIN_FORFEIT",
  "DOUBLE_FORFEIT",
  "DRAW_FORFEIT",
  "BYE",
  "HALF_POINT_BYE",
  "ZERO_POINT_BYE",
  "NOT_PLAYED",
];

test("the table covers every GameResult enum value", async () => {
  const { GameResult: Enum } = await import("@/generated/prisma/enums");
  expect([...RESULTS].sort()).toEqual(Object.values(Enum).sort());
});

// ─── Result → points ────────────────────────────────────────────────────────

type Pair<T> = [white: T, black: T];

/**
 * Reference: converter.gameResultToScore / gameResultToBlackScore (the bbp
 * engine's PastGame scores). Every other mapping is compared against it.
 */
const CONVERTER: Record<GameResult, Pair<number>> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [1, 0],
  BLACK_WIN_FORFEIT: [0, 1],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [0.5, 0.5],
  BYE: [1, 0],
  HALF_POINT_BYE: [0.5, 0],
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [0, 0],
};

/** tiebreak/score.ts getScoreForWhite / getScoreForBlack, default 1-½-0 scale. */
const TIEBREAK_SCORE: Record<GameResult, Pair<number>> = {
  ...CONVERTER,
  // DIFFERS from CONVERTER (and TRF): black gets the draw value for a
  // HALF_POINT_BYE (outcomeForBlack maps it to "draw").
  HALF_POINT_BYE: [0.5, 0.5],
};

/** The same helpers on the MATCH_POINTS_2_1_0 / GAME_POINTS_3_1_0 scales. */
const TIEBREAK_SCORE_2_1_0: Record<GameResult, Pair<number>> = {
  WHITE_WIN: [2, 0],
  BLACK_WIN: [0, 2],
  DRAW: [1, 1],
  WHITE_WIN_FORFEIT: [2, 0],
  BLACK_WIN_FORFEIT: [0, 2],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [1, 1],
  BYE: [2, 0],
  HALF_POINT_BYE: [1, 1],
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [0, 0],
};
const TIEBREAK_SCORE_3_1_0: Record<GameResult, Pair<number>> = {
  WHITE_WIN: [3, 0],
  BLACK_WIN: [0, 3],
  DRAW: [1, 1],
  WHITE_WIN_FORFEIT: [3, 0],
  BLACK_WIN_FORFEIT: [0, 3],
  DOUBLE_FORFEIT: [0, 0],
  DRAW_FORFEIT: [1, 1],
  BYE: [3, 0],
  HALF_POINT_BYE: [1, 1],
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [0, 0],
};

/** trf-export.ts private gameResultToScore, read back from the 001 points column. */
const TRF_POINTS: Record<GameResult, Pair<number>> = { ...CONVERTER }; // IDENTICAL to CONVERTER

/**
 * profile/load-profile-data.ts private scoreFromResult, read back from
 * loadProfileData().games. `null` = the game is dropped (not a played game).
 */
const PROFILE: Record<GameResult, Pair<number | null>> = {
  WHITE_WIN: [1, 0],
  BLACK_WIN: [0, 1],
  DRAW: [0.5, 0.5],
  WHITE_WIN_FORFEIT: [null, null], // DIFFERS: forfeits are dropped, not scored
  BLACK_WIN_FORFEIT: [null, null],
  DOUBLE_FORFEIT: [null, null],
  DRAW_FORFEIT: [null, null],
  BYE: [1, 1], // DIFFERS: black side of a BYE scores 1 (colour-blind)
  HALF_POINT_BYE: [0.5, 0.5], // DIFFERS from CONVERTER (black 0), same as TIEBREAK_SCORE
  ZERO_POINT_BYE: [0, 0],
  NOT_PLAYED: [null, null], // DIFFERS: dropped
};

/**
 * dwz-export.ts private resolveScores, read back from <pointWhite>/<pointBlack>.
 * Not a number mapping at all (Score_Type strings, walkovers "+"/"-"); `null` =
 * the game is omitted from the file.
 */
const DWZ_BOTH_PRESENT: Record<GameResult, Pair<string> | null> = {
  WHITE_WIN: ["1", "0"],
  BLACK_WIN: ["0", "1"],
  DRAW: ["0.5", "0.5"],
  WHITE_WIN_FORFEIT: ["+", "-"],
  BLACK_WIN_FORFEIT: ["-", "+"],
  DOUBLE_FORFEIT: ["-", "-"],
  DRAW_FORFEIT: ["-", "-"],
  BYE: null,
  HALF_POINT_BYE: null,
  ZERO_POINT_BYE: null,
  NOT_PLAYED: null,
};
/** A one-sided game (white present, no black): the present side's point. */
const DWZ_WHITE_ONLY: Record<GameResult, Pair<string> | null> = {
  WHITE_WIN: ["+", "-"],
  // The result names the winner by colour: a win of the missing black side is
  // a forfeit loss for the present white player, never a walkover win.
  BLACK_WIN: ["-", "-"],
  DRAW: null,
  WHITE_WIN_FORFEIT: ["+", "-"],
  BLACK_WIN_FORFEIT: ["-", "-"],
  DOUBLE_FORFEIT: ["-", "-"],
  DRAW_FORFEIT: null,
  BYE: ["+", "-"],
  HALF_POINT_BYE: ["0.5", "-"],
  ZERO_POINT_BYE: ["-", "-"],
  NOT_PLAYED: null,
};
/** A one-sided game (black present, no white): the mirror, the winner still named by colour. */
const DWZ_BLACK_ONLY: Record<GameResult, Pair<string> | null> = {
  WHITE_WIN: ["-", "-"],
  BLACK_WIN: ["-", "+"],
  DRAW: null,
  WHITE_WIN_FORFEIT: ["-", "-"],
  BLACK_WIN_FORFEIT: ["-", "+"],
  DOUBLE_FORFEIT: ["-", "-"],
  DRAW_FORFEIT: null,
  BYE: ["-", "+"],
  HALF_POINT_BYE: ["-", "0.5"],
  ZERO_POINT_BYE: ["-", "-"],
  NOT_PLAYED: null,
};

function trfPoints(result: GameResult): Pair<number> {
  const trf = buildTrfExport(
    {
      name: "Eq",
      city: "X",
      federation: "GER",
      chiefArbiter: null,
      deputyArbiter: null,
      dateFrom: new Date("2026-01-01T00:00:00Z"),
      dateTo: new Date("2026-01-02T00:00:00Z"),
      timeControl: null,
      rounds: 1,
      remarks: null,
      type: "SWISS",
    },
    [
      { id: "w", name: "White, W", startingRank: 1, title: null, ratingInternational: 2000, fideId: null, birthDate: null, federation: "GER", sex: "M" },
      { id: "b", name: "Black, B", startingRank: 2, title: null, ratingInternational: 2000, fideId: null, birthDate: null, federation: "GER", sex: "M" },
    ],
    [{ roundNumber: 1, pairings: [{ whitePlayerId: "w", blackPlayerId: "b", result }] }],
  );
  const lines = trf.split(/\r?\n/).filter((l) => l.startsWith("001"));
  // TRF16 001 record: points in columns 81-84.
  const points = lines.map((l) => Number(l.slice(80, 84).trim()));
  return [points[0], points[1]];
}

function dwzPoints(result: GameResult, white: boolean, black: boolean): Pair<string> | null {
  let xml: string;
  try {
    xml = dwzXml(result, white, black);
  } catch (err) {
    // The only game was dropped → the file has no games and the builder refuses
    // it (NO_GAMES). That is the "omitted" answer.
    if (err instanceof DwzExportValidationError && err.issues.every((i) => i.code === "NO_GAMES")) return null;
    throw err;
  }
  const w = /<(?:\w+:)?pointWhite>([^<]*)</.exec(xml);
  const b = /<(?:\w+:)?pointBlack>([^<]*)</.exec(xml);
  if (!w || !b) return null;
  return [w[1], b[1]];
}

function dwzXml(result: GameResult, white: boolean, black: boolean): string {
  return buildDwzExport(
    {
      id: "t1",
      name: "Eq",
      type: "SWISS",
      location: "Stuttgart",
      timeControl: "90/40+30",
      dateFrom: new Date("2026-01-01T00:00:00Z"),
      dateTo: new Date("2026-01-02T00:00:00Z"),
      rounds: 1,
      website: null,
      remarks: null,
      ageGroups: null,
      sender: null,
    },
    [
      { startingRank: 1, name: "White, W", ratingInternational: 0, fideId: null, nationalId: null, pkz: null, club: null, birthDate: new Date("1990-01-01T00:00:00Z"), sex: "M", active: true },
      { startingRank: 2, name: "Black, B", ratingInternational: 0, fideId: null, nationalId: null, pkz: null, club: null, birthDate: new Date("1990-01-01T00:00:00Z"), sex: "M", active: true },
    ],
    [{ round: 1, whiteStartingRank: white ? 1 : null, blackStartingRank: black ? 2 : null, result }],
    { fileUUID: "00000000-0000-4000-8000-000000000000", creationDate: new Date("2026-01-03T00:00:00Z") },
  );
}

async function profileScores(): Promise<Record<GameResult, Pair<number | null>>> {
  findPlayersForProfileKey.mockResolvedValue([
    { id: "p1", tournamentId: "t1", tournament: { id: "t1", name: "T", dateFrom: new Date("2026-01-01T00:00:00Z") } },
  ]);
  const rawGames = RESULTS.flatMap((result, i) => [
    { roundNumber: i + 1, opponentId: "o", opponentName: `${result}|white`, opponentRating: 2000, isWhite: true, result },
    { roundNumber: i + 1, opponentId: "o", opponentName: `${result}|black`, opponentRating: 2000, isWhite: false, result },
  ]);
  loadPlayerDwzHistory.mockResolvedValue({ player: { ratingOld: 2000 }, history: [], rawGames });
  const { games } = await loadProfileData("key");
  const byName = new Map(games.map((g) => [g.opponentName, g.score]));
  return Object.fromEntries(
    RESULTS.map((r) => [r, [byName.get(`${r}|white`) ?? null, byName.get(`${r}|black`) ?? null]]),
  ) as Record<GameResult, Pair<number | null>>;
}

describe("result → points, every GameResult × colour", () => {
  test.each(RESULTS)("%s", (result) => {
    expect([gameResultToScore(result), gameResultToBlackScore(result)]).toEqual(CONVERTER[result]);
    expect([getScoreForWhite(result), getScoreForBlack(result)]).toEqual(TIEBREAK_SCORE[result]);
    expect([getScoreForWhite(result, null), getScoreForBlack(result, null)]).toEqual(TIEBREAK_SCORE[result]);
    expect([
      getScoreForWhite(result, "GAME_POINTS_1_HALF_0"),
      getScoreForBlack(result, "GAME_POINTS_1_HALF_0"),
    ]).toEqual(TIEBREAK_SCORE[result]);
    expect([
      getScoreForWhite(result, "MATCH_POINTS_2_1_0"),
      getScoreForBlack(result, "MATCH_POINTS_2_1_0"),
    ]).toEqual(TIEBREAK_SCORE_2_1_0[result]);
    expect([
      getScoreForWhite(result, "GAME_POINTS_3_1_0"),
      getScoreForBlack(result, "GAME_POINTS_3_1_0"),
    ]).toEqual(TIEBREAK_SCORE_3_1_0[result]);
    expect(trfPoints(result)).toEqual(TRF_POINTS[result]);
    expect(dwzPoints(result, true, true)).toEqual(DWZ_BOTH_PRESENT[result]);
    expect(dwzPoints(result, true, false)).toEqual(DWZ_WHITE_ONLY[result]);
    expect(dwzPoints(result, false, true)).toEqual(DWZ_BLACK_ONLY[result]);
  });

  test("profile games (loadProfileData → private scoreFromResult)", async () => {
    expect(await profileScores()).toEqual(PROFILE);
  });

  test("summary: where the numeric mappings agree with converter.gameResultToScore/BlackScore", async () => {
    const profile = await profileScores();
    const differing = (table: Record<GameResult, Pair<number | null>>) =>
      RESULTS.filter((r) => JSON.stringify(table[r]) !== JSON.stringify(CONVERTER[r]));
    expect({
      tiebreakScore: differing(TIEBREAK_SCORE),
      trf: differing(Object.fromEntries(RESULTS.map((r) => [r, trfPoints(r)])) as Record<GameResult, Pair<number>>),
      profile: differing(profile),
    }).toEqual({
      tiebreakScore: ["HALF_POINT_BYE"],
      trf: [],
      profile: [
        "WHITE_WIN_FORFEIT",
        "BLACK_WIN_FORFEIT",
        "DOUBLE_FORFEIT",
        "DRAW_FORFEIT",
        "BYE",
        "HALF_POINT_BYE",
        "NOT_PLAYED",
      ],
    });
  });
});

// ─── Score formatters ───────────────────────────────────────────────────────

const ROOT = path.resolve(__dirname, "../../..");

/**
 * Evaluate an unexported one-parameter formatter straight from its source file
 * (client components and module-private helpers cannot be imported). Type
 * annotations are stripped; the body must be plain JS.
 */
function loadPrivateFormatter(file: string, name: string): (n: number) => string {
  const source = readFileSync(path.join(ROOT, file), "utf8");
  const match = new RegExp(`function ${name}\\((\\w+): number\\): string \\{([\\s\\S]*?)\\n\\}`).exec(source);
  if (!match) throw new Error(`${name} not found in ${file}`);
  return new Function(match[1], match[2]) as (n: number) => string;
}

const FORMATTERS: Record<string, (n: number) => string> = {
  "reports/format.formatScore": formatScore,
  "public/pairing-points.formatPoints": formatPoints,
  "reports it1-report formatGameScore": loadPrivateFormatter("src/components/reports/it1-report.tsx", "formatGameScore"),
  "export/excel gameScoreLabel": loadPrivateFormatter("src/lib/export/excel.ts", "gameScoreLabel"),
};

const HALF_STEPS = Array.from({ length: 41 }, (_, i) => i / 2);
/** Expected "5" / "4.5" output over 0..20 in half steps. */
const PLAIN = HALF_STEPS.map((n) => (n % 1 === 0 ? String(n) : `${Math.floor(n)}.5`));
/** The two IT1 game-score helpers render 0.5 as "½" and agree elsewhere. */
const HALF_GLYPH = PLAIN.map((s) => (s === "0.5" ? "½" : s));

describe("score formatters over 0..20 in half steps", () => {
  test("formatPoints is a re-export of formatScore (merged in C6)", () => {
    expect(formatPoints).toBe(formatScore);
  });

  test.each(Object.entries({
    "reports/format.formatScore": PLAIN,
    "public/pairing-points.formatPoints": PLAIN,
    // DIFFERS at 0.5 only: "½" instead of "0.5".
    "reports it1-report formatGameScore": HALF_GLYPH,
    "export/excel gameScoreLabel": HALF_GLYPH,
  }))("%s", (name, expected) => {
    expect(HALF_STEPS.map(FORMATTERS[name])).toEqual(expected);
  });

  test("off-grid inputs (recorded, not used today): all formatters agree except the ½ glyph", () => {
    const inputs = [0.25, 2 / 3, 1.75, -0.5, -1, 100];
    const out = Object.fromEntries(Object.entries(FORMATTERS).map(([name, fn]) => [name, inputs.map(fn)]));
    const plain = ["0.3", "0.7", "1.8", "-0.5", "-1", "100"];
    expect(out).toEqual({
      "reports/format.formatScore": plain,
      "public/pairing-points.formatPoints": plain,
      "reports it1-report formatGameScore": plain,
      "export/excel gameScoreLabel": plain,
    });
  });
});

// ─── RESULT_DISPLAY tables ──────────────────────────────────────────────────

describe("RESULT_DISPLAY: reports/format.formatResult vs pairing/result-display", () => {
  const TABLE: Record<GameResult, [reports: string, pairing: string]> = {
    WHITE_WIN: ["1 - 0", "1 - 0"],
    BLACK_WIN: ["0 - 1", "0 - 1"],
    DRAW: ["½ - ½", "½ - ½"],
    WHITE_WIN_FORFEIT: ["+ - -", "1 - 0 ff"], // DIFFERS
    BLACK_WIN_FORFEIT: ["- - +", "0 - 1 ff"], // DIFFERS
    DOUBLE_FORFEIT: ["- - -", "0 - 0 ff"], // DIFFERS
    DRAW_FORFEIT: ["½ff - ½ff", "½ - ½ ff"], // DIFFERS
    BYE: ["1 - bye", "1 (bye)"], // DIFFERS
    HALF_POINT_BYE: ["½ - bye", "½ (bye)"], // DIFFERS
    ZERO_POINT_BYE: ["0 - bye", "0 (bye)"], // DIFFERS
    NOT_PLAYED: ["", "—"], // DIFFERS
  };

  test.each(RESULTS)("%s", (result) => {
    expect([formatResult(result), PAIRING_RESULT_DISPLAY[result]]).toEqual(TABLE[result]);
  });

  test("only the three played results agree", () => {
    expect(RESULTS.filter((r) => formatResult(r) === PAIRING_RESULT_DISPLAY[r])).toEqual([
      "WHITE_WIN",
      "BLACK_WIN",
      "DRAW",
    ]);
  });

  test("fallbacks for unknown / empty values differ too", () => {
    expect([formatResult("BOGUS"), getResultLabel("BOGUS")]).toEqual(["", "BOGUS"]);
    expect([formatResult(""), getResultLabel("")]).toEqual(["", "—"]);
    expect(getResultLabel(null)).toBe("—");
  });
});
