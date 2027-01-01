/**
 * The moves of a score sheet (docs/plans/score-sheets-dwz-surveys-readability.md).
 * Pure and client-safe. What was written stays as it is (`text`); every move is
 * checked against the position. A move that is not settled stops the reading:
 * nothing is guessed to go on, the player settles it.
 */
import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { Move, NormalMove } from "chessops/types";
import { makeSquare, makeUci } from "chessops/util";
import { z } from "zod";

export const LETTERS = ["de", "en"] as const;
export type Letters = (typeof LETTERS)[number];

export const MAX_MOVES = 1200;

export const entrySchema = z.object({
  /** As written or read. */
  text: z.string().max(20),
  /** The move the player settled on; null: read from the text. */
  san: z.string().max(12).nullable(),
  /** Read badly: shown to the player even where a legal move fits. */
  unsure: z.boolean().optional(),
});
export type SheetEntry = z.infer<typeof entrySchema>;
export const entriesSchema = z.array(entrySchema).max(MAX_MOVES);

export type EntryState = "ok" | "unsure" | "illegal" | "unreadable" | "waiting";

export interface CheckedEntry {
  state: EntryState;
  /** The legal move it stands for. */
  san: string | null;
  uci: string | null;
  /** Legal moves in this position that look like the text, the closest first. */
  suggestions: string[];
}

export interface CheckedSheet {
  entries: CheckedEntry[];
  /** The moves up to the first one that is not settled. */
  moves: { san: string; uci: string }[];
  /** Every move is settled. */
  complete: boolean;
}

const GERMAN: Record<string, string> = { K: "K", Q: "D", R: "T", B: "L", N: "S" };
const FROM_GERMAN = Object.fromEntries(Object.entries(GERMAN).map(([en, de]) => [de, en]));

/** A SAN with the piece letters of the language: Nf3 → Sf3, e8=Q → e8=D. */
export const inLetters = (san: string, letters: Letters): string => (letters === "en" || san.startsWith("O") ? san : san.replace(/[KQRBN]/g, (c) => GERMAN[c]));

/** Castling, capture and check signs, move numbers and spaces aside: what is compared. */
function plain(text: string): string {
  const s = text
    .normalize("NFKC")
    .replace(/^\s*\d+\s*(\.{1,3}|…)\s*/, "")
    .replace(/\s+/g, "")
    .replace(/[–—−]/g, "-");
  const castling = /^[0oO](-?[0oO]){1,2}[+#!?]*$/.exec(s);
  if (castling) return s.replace(/[^0oO]/g, "").length === 3 ? "O-O-O" : "O-O";
  return s.replace(/e\.?p\.?$/i, "").replace(/[x×:+#!?=()/-]|†/g, "");
}

/** The English form of a written move; an unknown letter stays and fits nothing. */
function normalized(text: string, letters: Letters): string {
  const s = plain(text);
  if (s.startsWith("O-O")) return s;
  // A small piece letter counts, unless it is also a file (dc6 is a pawn).
  const capital = s.replace(/^[kqrntls](?=[a-h1-8])/, (c) => c.toUpperCase()).replace(/(?<=[18])[a-z]$/, (c) => c.toUpperCase());
  return letters === "de" ? capital.replace(/[A-Z]/g, (c) => FROM_GERMAN[c] ?? (c === "B" ? "P" : "?")).replace(/^P/, "") : capital.replace(/^P/, "");
}

interface Legal {
  san: string;
  uci: string;
  move: NormalMove;
  /** Every way to write it. */
  forms: Set<string>;
}

const PROMOTION = ["queen", "rook", "bishop", "knight"] as const;
const LETTER: Record<string, string> = { king: "K", queen: "Q", rook: "R", bishop: "B", knight: "N", pawn: "" };

function legalMoves(pos: Chess): Legal[] {
  const all: Legal[] = [];
  for (const [from, targets] of pos.allDests()) {
    const role = pos.board.getRole(from)!;
    for (const to of targets) {
      const promotes = role === "pawn" && (to < 8 || to >= 56);
      for (const promotion of promotes ? PROMOTION : [undefined]) {
        const move: NormalMove = { from, to, promotion };
        const san = makeSan(pos, move);
        const forms = new Set([plain(san)]);
        if (!san.startsWith("O")) {
          const [a, b, letter, end] = [makeSquare(from), makeSquare(to), LETTER[role], promotion ? LETTER[promotion] : ""];
          // Also written with more than needed: Ng1f3, Ngf3, N1f3, e2e4, exd (pawn captures by files).
          for (const origin of ["", a, a[0], a[1]]) forms.add(`${letter}${origin}${b}${end}`);
          if (role === "pawn" && a[0] !== b[0]) {
            forms.delete(`${b}${end}`);
            forms.add(`${a[0]}${b[0]}${end}`);
          }
        }
        all.push({ san, uci: makeUci(move), move, forms });
      }
    }
  }
  return all;
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

const MAX_SUGGESTIONS = 6;
/** Legal moves that look like the text; nothing alike: none. */
function similar(form: string, legal: readonly Legal[]): string[] {
  if (!form || form === "?") return [];
  return legal
    .map((m) => ({ san: m.san, d: Math.min(...[...m.forms].map((f) => distance(form, f))) }))
    .filter((m) => m.d <= 2 && m.d < Math.max(form.length, 2))
    .sort((a, b) => a.d - b.d || a.san.localeCompare(b.san))
    .slice(0, MAX_SUGGESTIONS)
    .map((m) => m.san);
}

export function startPosition(fen: string): Chess | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const pos = Chess.fromSetup(setup.value);
  return pos.isErr ? null : pos.value;
}

const WAITING: CheckedEntry = { state: "waiting", san: null, uci: null, suggestions: [] };

/** Checks a sheet move by move. */
export function checkSheet(startFen: string, entries: readonly SheetEntry[], letters: Letters): CheckedSheet {
  const pos = startPosition(startFen);
  const checked: CheckedEntry[] = [];
  const moves: { san: string; uci: string }[] = [];
  let stopped = pos === null;
  for (const entry of entries) {
    if (stopped || !pos) {
      checked.push(WAITING);
      continue;
    }
    const legal = legalMoves(pos);
    const form = normalized(entry.text, letters);
    const found = entry.san !== null ? legal.filter((m) => m.san === entry.san) : legal.filter((m) => m.forms.has(form));
    if (found.length === 1) {
      const unsure = entry.san === null && entry.unsure === true;
      checked.push({ state: unsure ? "unsure" : "ok", san: found[0].san, uci: found[0].uci, suggestions: unsure ? [found[0].san, ...similar(form, legal).filter((s) => s !== found[0].san)] : [] });
      moves.push({ san: found[0].san, uci: found[0].uci });
      pos.play(found[0].move as Move);
      continue;
    }
    stopped = true;
    if (found.length > 1) checked.push({ state: "unsure", san: null, uci: null, suggestions: found.map((m) => m.san) });
    else checked.push({ state: entry.san !== null || /[a-hO]/.test(form) ? "illegal" : "unreadable", san: null, uci: null, suggestions: similar(form, legal) });
  }
  return { entries: checked, moves, complete: checked.length > 0 && checked.every((c) => c.state === "ok") };
}

export const RESULT_TAGS = ["1-0", "0-1", "1/2-1/2"] as const;
export type ResultTag = (typeof RESULT_TAGS)[number];

/** Written moves in one text (typed, pasted or read): the moves and the result at the end. Comments and clock times are left out. */
export function splitMoves(text: string): { moves: string[]; result: ResultTag | null } {
  const bare = text.replace(/\{[^}]*\}|;[^\n]*|\$\d+|\[[^\]\n]*\]/g, " ").replace(/½/g, "1/2");
  const result = /(?:^|\s)(1\s*[-:]\s*0|0\s*[-:]\s*1|1\/2\s*[-:]\s*1\/2)\s*\.?\s*$/.exec(bare)?.[1].replace(/\s/g, "").replace(":", "-") ?? null;
  const body = result ? bare.slice(0, bare.trimEnd().length - (/(1\s*[-:]\s*0|0\s*[-:]\s*1|1\/2\s*[-:]\s*1\/2)\s*\.?$/.exec(bare.trimEnd())?.[0].length ?? 0)) : bare;
  const moves = body
    .replace(/(^|\s)\d+\s*(\.{1,3}|…)/g, " ")
    .split(/[\s,|]+/)
    .filter((t) => t && !/^\d+\.?$/.test(t) && !/^[-.…]+$/.test(t));
  return { moves: moves.slice(0, MAX_MOVES).map((m) => m.slice(0, 20)), result: result as ResultTag | null };
}

/** German letters where one of them occurs (D, T, L, S), English ones where N, Q or R does; else as before. */
export function detectLetters(moves: readonly string[], fallback: Letters): Letters {
  const count = (re: RegExp) => moves.filter((m) => re.test(m)).length;
  const [de, en] = [count(/^[DTLS]|=?[DTLS][+#]?$/), count(/^[NQR]|=?[NQR][+#]?$/)];
  return de > en ? "de" : en > de ? "en" : fallback;
}

/** The result on the board, where the last position decides it. */
export function boardResult(startFen: string, sheet: CheckedSheet): ResultTag | null {
  const pos = startPosition(startFen);
  if (!pos || !sheet.complete) return null;
  for (const m of sheet.moves) {
    const legal = legalMoves(pos).find((x) => x.uci === m.uci);
    if (!legal) return null;
    pos.play(legal.move);
  }
  if (pos.isCheckmate()) return pos.turn === "white" ? "0-1" : "1-0";
  return pos.isStalemate() || pos.isInsufficientMaterial() ? "1/2-1/2" : null;
}
