/**
 * Double elimination with "everybody starts in the upper bracket" off
 * (`Tournament.koAllStartUpper`, docs/plans/double-elimination.md): the better
 * half of the seeding starts in the upper (winner) bracket, the other half in
 * the lower (loser) bracket, where the first loss is the last one. The
 * director may move players before the start (`Player.koBracket`). Pure,
 * browser-safe.
 */
import type { BracketRound } from "./bracket-ranking";

/** Each bracket needs a match to start with. */
export const MIN_PER_BRACKET = 2;

export type StartBracket = "WINNER" | "LOSER";

export function readStartBracket(value: string | null | undefined): StartBracket | null {
  return value === "WINNER" || value === "LOSER" ? value : null;
}

/** Whether this tournament's bracket starts split. */
export function startsSplit(tournament: { koBracketFormat?: string | null; koAllStartUpper?: boolean | null }): boolean {
  return tournament.koBracketFormat === "DOUBLE_ELIMINATION" && tournament.koAllStartUpper === false;
}

/**
 * Who starts where, both in the order of the seeding given. Players without a
 * choice of the director fill the upper bracket up to its half (an odd field:
 * one more there), the better seeded first.
 */
export function splitStart<P extends { id: string; koBracket?: string | null }>(seeded: readonly P[]): { upper: P[]; lower: P[] } {
  const target = Math.ceil(seeded.length / 2);
  let free = target - seeded.filter((p) => readStartBracket(p.koBracket) === "WINNER").length;
  const upperIds = new Set(
    seeded.flatMap((p) => {
      const chosen = readStartBracket(p.koBracket);
      if (chosen === "WINNER") return [p.id];
      if (chosen === "LOSER" || free <= 0) return [];
      free--;
      return [p.id];
    }),
  );
  return { upper: seeded.filter((p) => upperIds.has(p.id)), lower: seeded.filter((p) => !upperIds.has(p.id)) };
}

export function isPlayableSplit({ upper, lower }: { upper: readonly unknown[]; lower: readonly unknown[] }): boolean {
  return upper.length >= MIN_PER_BRACKET && lower.length >= MIN_PER_BRACKET;
}

/**
 * Who started in the loser bracket, read from the rounds: in its first round
 * without a place in the winner bracket's first one. Empty for a bracket
 * everybody started in the upper half of.
 */
export function lowerStarters(rounds: readonly Pick<BracketRound, "koBracketType" | "koRoundIndex" | "koTiebreakStage" | "games">[]): Set<string> {
  const first = (type: string) =>
    new Set(
      rounds
        .filter((r) => (r.koBracketType ?? "WINNER") === type && (r.koRoundIndex ?? 0) === 0 && !r.koTiebreakStage)
        .flatMap((r) => r.games.flatMap((g) => (g.b === null ? [g.a] : [g.a, g.b]))),
    );
  const upper = first("WINNER");
  if (upper.size === 0) return new Set();
  return new Set([...first("LOSER")].filter((id) => !upper.has(id)));
}
