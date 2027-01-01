/** Pure decisions of the club rating screens. */
import type { RatedResult } from "@/lib/club-rating/elo";

export const OUTCOMES = ["won", "drawn", "lost"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type Colour = "WHITE" | "BLACK";

/** The game's result from the entering player's point of view. */
export function resultOf(colour: Colour, outcome: Outcome): RatedResult {
  if (outcome === "drawn") return "DRAW";
  return (outcome === "won") === (colour === "WHITE") ? "WHITE_WIN" : "BLACK_WIN";
}

export const RESULT_LABEL: Record<RatedResult, string> = { WHITE_WIN: "1 – 0", DRAW: "½ – ½", BLACK_WIN: "0 – 1" };
export const SCORE_LABEL = { 0: "0", 0.5: "½", 1: "1" } as const;

/** "+12", "−8", "±0" of the shown (rounded) ratings. */
export function changeLabel(before: number, after: number): string {
  const change = Math.round(after) - Math.round(before);
  return change === 0 ? "±0" : change > 0 ? `+${change}` : `−${-change}`;
}

/** Round axis values around the ratings: 3 to 6 lines at 10, 20, 50, 100 … */
export function ratingTicks(values: readonly number[]): number[] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const steps = [10, 20, 50, 100, 200, 500, 1000];
  const step = steps.find((s) => (high - low) / s <= 4) ?? 1000;
  const from = Math.floor(low / step) * step;
  const to = Math.max(Math.ceil(high / step) * step, from + step);
  return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
}
