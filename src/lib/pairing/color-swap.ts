import type { GameResult } from "@/generated/prisma/client";
import { parseEncounterResults, type StoredGame } from "@/lib/encounter/games";

/**
 * Color-swap correction (docs/qa/pairing-color-correction.md).
 *
 * `Pairing.result` is a SINGLE white-relative enum — there is no per-player
 * result column. Swapping the two seats therefore MUST mirror the stored
 * result, otherwise the point silently moves from one player to the other.
 *
 * The mapping is an involution: `mirror(mirror(r)) === r` for every member.
 *
 * - `WHITE_WIN`          ↔ `BLACK_WIN`
 * - `WHITE_WIN_FORFEIT`  ↔ `BLACK_WIN_FORFEIT`
 * - `DRAW`, `DOUBLE_FORFEIT`, `DRAW_FORFEIT`, `NOT_PLAYED` — symmetric, identity
 * - `BYE`, `HALF_POINT_BYE`, `ZERO_POINT_BYE` — a bye has no second seat to
 *   swap with. The API refuses to swap bye pairings outright; the identity
 *   mapping here is defensive so this helper is total and never throws.
 *
 * The switch is exhaustive on `GameResult`: adding a member to the Prisma enum
 * without extending this function fails to typecheck (the `never` assignment
 * in the default branch).
 */
export function mirrorResultForColorSwap(result: GameResult): GameResult {
  switch (result) {
    case "WHITE_WIN":
      return "BLACK_WIN";
    case "BLACK_WIN":
      return "WHITE_WIN";
    case "WHITE_WIN_FORFEIT":
      return "BLACK_WIN_FORFEIT";
    case "BLACK_WIN_FORFEIT":
      return "WHITE_WIN_FORFEIT";
    case "DRAW":
    case "DOUBLE_FORFEIT":
    case "DRAW_FORFEIT":
    case "NOT_PLAYED":
      return result;
    case "BYE":
    case "HALF_POINT_BYE":
    case "ZERO_POINT_BYE":
      return result;
    default: {
      const exhaustive: never = result;
      return exhaustive;
    }
  }
}

/**
 * The single games of an encounter, read from the other side: like `result`
 * they are stored from the row's white player's side. Null when none is stored.
 */
export function mirrorEncounterResults(stored: unknown): StoredGame[] | null {
  const games = parseEncounterResults(stored)?.map(mirrorResultForColorSwap);
  if (!games) return null;
  // A game keeps its format and weight.
  return games.map((r, i) => {
    const before = (stored as StoredGame[])[i];
    return typeof before === "object" ? { ...before, r } : r;
  });
}

/**
 * Whether every game of a non-KO round carries a result — the exact predicate
 * the round PATCH handler's auto-complete branch uses
 * (`!pairings.some(p => p.result === "NOT_PLAYED")`).
 *
 * Byes (`BYE` / `HALF_POINT_BYE` / `ZERO_POINT_BYE`) are results, so they never
 * block completion. Used by the color-swap route to re-lock a round that was
 * reopened purely to fix the colors and is otherwise fully resulted.
 */
export function roundIsFullyResulted(
  pairings: { result: GameResult }[],
): boolean {
  return !pairings.some((p) => p.result === "NOT_PLAYED");
}
