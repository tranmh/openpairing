import type { GameResult } from "@/generated/prisma/client";
import { encounterScoreLabel } from "@/lib/encounter/display";

/**
 * Result labels for the pairing UI (dashboard pairings, team and KO views,
 * result selects, player portal): "1 - 0 ff" forfeits, "1 (bye)", "—" for
 * NOT_PLAYED. Deliberately different from reports/format.ts
 * `REPORT_RESULT_DISPLAY`, the print-report / Excel convention; they agree
 * only on WHITE_WIN, BLACK_WIN and DRAW. See
 * src/lib/__tests__/score-equivalence.test.ts.
 */
export const RESULT_DISPLAY: Record<GameResult, string> = {
  NOT_PLAYED: "—",
  WHITE_WIN: "1 - 0",
  BLACK_WIN: "0 - 1",
  DRAW: "½ - ½",
  WHITE_WIN_FORFEIT: "1 - 0 ff",
  BLACK_WIN_FORFEIT: "0 - 1 ff",
  DOUBLE_FORFEIT: "0 - 0 ff",
  DRAW_FORFEIT: "½ - ½ ff",
  BYE: "1 (bye)",
  HALF_POINT_BYE: "½ (bye)",
  ZERO_POINT_BYE: "0 (bye)",
};

export const RESULT_OPTIONS = [
  { value: "NOT_PLAYED", label: RESULT_DISPLAY.NOT_PLAYED },
  { value: "WHITE_WIN", label: RESULT_DISPLAY.WHITE_WIN },
  { value: "DRAW", label: RESULT_DISPLAY.DRAW },
  { value: "BLACK_WIN", label: RESULT_DISPLAY.BLACK_WIN },
  { value: "WHITE_WIN_FORFEIT", label: RESULT_DISPLAY.WHITE_WIN_FORFEIT },
  { value: "DRAW_FORFEIT", label: RESULT_DISPLAY.DRAW_FORFEIT },
  { value: "BLACK_WIN_FORFEIT", label: RESULT_DISPLAY.BLACK_WIN_FORFEIT },
  { value: "DOUBLE_FORFEIT", label: RESULT_DISPLAY.DOUBLE_FORFEIT },
] as const satisfies readonly { value: GameResult; label: string }[];

// Pre-built map for Base UI Select's `items` prop. Required: without it,
// `<SelectValue placeholder="—" />` renders the raw enum value (e.g. "NOT_PLAYED")
// for set values, since placeholder only applies when no value is selected.
export const RESULT_OPTIONS_AS_ITEMS: Record<string, string> = Object.fromEntries(
  RESULT_OPTIONS.map((opt) => [opt.value, opt.label]),
);

/** A pairing's result in a list: an encounter's score ("2 : 1"), else the result. */
export function getPairingResultLabel(row: { result: string | null | undefined; encounterResults?: unknown }): string {
  return encounterScoreLabel(row) ?? getResultLabel(row.result);
}

export function getResultLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return RESULT_DISPLAY[value as GameResult] ?? value;
}
