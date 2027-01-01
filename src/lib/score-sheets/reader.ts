/**
 * The seam for a service that reads a photographed score sheet
 * (docs/plans/score-sheets-dwz-surveys-readability.md). None is chosen yet:
 * `sheetReader()` answers null and the app offers no reading. A service hands
 * back what is written, word by word; the moves are checked here, never by it.
 */
import { detectLetters, splitMoves, type Letters, type ResultTag, type SheetEntry } from "./notation";

export interface ReadWord {
  text: string;
  /** 0 to 1. */
  confidence: number;
}

export interface SheetReader {
  /** The moves in playing order, page after page. An illegible move is a word too ("?"), never left out or guessed. */
  read(pages: readonly Buffer[]): Promise<ReadWord[]>;
}

export const sheetReader = (): SheetReader | null => null;

/** Below this a move is shown to the player for a decision. */
export const SURE = 0.85;

export function entriesFromWords(words: readonly ReadWord[], fallback: Letters): { letters: Letters; entries: SheetEntry[]; result: ResultTag | null } {
  const result = words.length > 0 ? splitMoves(words.slice(-2).map((w) => w.text).join(" ")).result : null;
  const entries = words.flatMap((w): SheetEntry[] => {
    const { moves } = splitMoves(w.text);
    // Nothing that could be a move: kept as an unreadable one, unless it is a number or the result.
    if (moves.length === 0) return /\d|½/.test(w.text) || !w.text.trim() ? [] : [{ text: w.text.trim().slice(0, 20), san: null, unsure: true }];
    return moves.map((text) => ({ text, san: null, ...(w.confidence < SURE ? { unsure: true } : {}) }));
  });
  return { letters: detectLetters(entries.map((e) => e.text), fallback), entries, result };
}
