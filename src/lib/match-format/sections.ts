/**
 * The sections of a match (docs/plans/match-formats.md): one or more formats
 * played one after the other, e.g. 1 rapid game, then 2 blitz games. Each has
 * its time control, its number of games and its weight, the factor a game's
 * points count with in the match score.
 *
 * Stored as JSON text on the tournament (`matchSections`, and per bracket
 * round `koRoundSections`); every game row carries its own section as
 * `gameFormat` / `gameTimeControl` / `gameWeight`. Without sections nothing of
 * this applies: one format, every game counts 1. Pure, browser-safe.
 */
import type { TimeControlType } from "@/generated/prisma/client";

export const MATCH_FORMATS = ["STANDARD", "RAPID", "BLITZ"] as const satisfies readonly TimeControlType[];

/** Who has White in game 1 of a 1-against-1 match: by starting rank, or drawn by lot. */
export const MATCH_FIRST_WHITE = ["FIRST", "SECOND", "DRAW"] as const;
export type MatchFirstWhite = (typeof MATCH_FIRST_WHITE)[number];

export interface MatchSection {
  format: TimeControlType;
  /** As the arbiter wrote it, e.g. "15+10" (minutes + seconds per move). */
  timeControl: string;
  games: number;
  weight: number;
}

/** The most games one match can have, all sections together. */
export const MAX_MATCH_GAMES = 30;
export const MAX_MATCH_SECTIONS = 6;
export const MAX_WEIGHT = 100;

/** What a game row stores of its section. */
export interface GameSectionFields {
  gameFormat: TimeControlType | null;
  gameTimeControl: string | null;
  gameWeight: number | null;
}

/** Points added up without the noise of binary fractions (0.1 + 0.2). */
export function roundPoints(points: number): number {
  return Math.round(points * 1e6) / 1e6;
}

/** The factor of a game row; 1 for a row without a section. */
export function weightOf(row: { gameWeight?: number | null }): number {
  return row.gameWeight ?? 1;
}

/** A rapid or blitz game of a match of several formats: not rated as a classical game. */
export function isQuickGame(row: { gameFormat?: TimeControlType | null }): boolean {
  return row.gameFormat != null && row.gameFormat !== "STANDARD";
}

/** A game of another format than the tournament's own: in no list made for that format. */
export function isOtherFormat(row: { gameFormat?: TimeControlType | null }, own: TimeControlType): boolean {
  return row.gameFormat != null && row.gameFormat !== own;
}

function isSection(value: unknown): value is MatchSection {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    (MATCH_FORMATS as readonly unknown[]).includes(s.format) &&
    typeof s.timeControl === "string" &&
    Number.isInteger(s.games) &&
    (s.games as number) >= 1 &&
    typeof s.weight === "number" &&
    s.weight > 0
  );
}

function asSections(value: unknown): MatchSection[] | null {
  if (!Array.isArray(value) || value.length === 0 || !value.every(isSection)) return null;
  return value.map(({ format, timeControl, games, weight }) => ({ format, timeControl, games, weight }));
}

function parsed(text: unknown): unknown {
  if (typeof text !== "string") return text;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** `Tournament.matchSections` (or the same as an array); null = no sections. */
export function readSections(value: unknown): MatchSection[] | null {
  return asSections(parsed(value));
}

/** `Tournament.koRoundSections`: round key → its sections. */
export function readRoundSections(value: unknown): Record<string, MatchSection[]> {
  const map = parsed(value);
  if (typeof map !== "object" || map === null || Array.isArray(map)) return {};
  return Object.fromEntries(
    Object.entries(map).flatMap(([key, sections]) => {
      const own = asSections(sections);
      return own ? [[key, own]] : [];
    }),
  );
}

export function sectionsTotal(sections: readonly MatchSection[]): number {
  return sections.reduce((n, s) => n + s.games, 0);
}

/** The section of game `n` (from 1); null beyond the last one. */
export function sectionOfGame(sections: readonly MatchSection[] | null | undefined, n: number): MatchSection | null {
  let last = 0;
  for (const s of sections ?? []) {
    last += s.games;
    if (n <= last) return s;
  }
  return null;
}

/** What game `n` of a match stores of its section. */
export function gameSectionFields(sections: readonly MatchSection[] | null | undefined, n: number): GameSectionFields {
  const s = sectionOfGame(sections, n);
  return s
    ? { gameFormat: s.format, gameTimeControl: s.timeControl, gameWeight: s.weight }
    : { gameFormat: null, gameTimeControl: null, gameWeight: null };
}

// ─── Time control ───────────────────────────────────────

/**
 * Minutes for a game of 60 moves, as FIDE reckons a time control: the base
 * time plus 60 times the increment. Reads "15+10", "90 + 30", "3 min + 2 s",
 * "90/40+30+30" (periods in minutes, the last number the increment when there
 * are three); null for a text it cannot read.
 */
export function minutesPerPlayer(timeControl: string): number | null {
  const parts = timeControl
    .toLowerCase()
    .replace(/,/g, ".")
    .split("+")
    .map((p) => p.match(/\d+(?:\.\d+)?/)?.[0])
    .map((p) => (p === undefined ? null : Number(p)));
  if (parts.length === 0 || parts.length > 4 || parts.some((p) => p === null)) return null;
  const numbers = parts as number[];
  if (numbers.length === 1) return numbers[0];
  const increment = numbers[numbers.length - 1];
  return roundPoints(numbers.slice(0, -1).reduce((a, b) => a + b, 0) + increment);
}

export type TimeControlIssue =
  /** The text names no time the app can read. */
  | { code: "unreadable" }
  /** It belongs to another format: what it is instead. */
  | { code: "otherFormat"; format: TimeControlType; minutes: number }
  /** Blitz of 3 minutes or less: no FIDE format. */
  | { code: "tooShort"; minutes: number };

/** The FIDE format of a time: blitz up to 10 minutes, rapid below 60, else classical. */
export function formatOfMinutes(minutes: number): TimeControlType {
  return minutes <= 10 ? "BLITZ" : minutes < 60 ? "RAPID" : "STANDARD";
}

/** Whether the time control fits the format (FIDE Rapid and Blitz Rating Regulations 1.1); null = it does. */
export function timeControlIssue(format: TimeControlType, timeControl: string): TimeControlIssue | null {
  const minutes = minutesPerPlayer(timeControl);
  if (minutes === null) return { code: "unreadable" };
  const actual = formatOfMinutes(minutes);
  if (actual !== format) return { code: "otherFormat", format: actual, minutes };
  return minutes <= 3 ? { code: "tooShort", minutes } : null;
}

/** A section to start from in the forms. */
export const SECTION_DEFAULTS: Record<TimeControlType, MatchSection> = {
  STANDARD: { format: "STANDARD", timeControl: "90+30", games: 1, weight: 1 },
  RAPID: { format: "RAPID", timeControl: "15+10", games: 1, weight: 1 },
  BLITZ: { format: "BLITZ", timeControl: "3+2", games: 2, weight: 1 },
};
