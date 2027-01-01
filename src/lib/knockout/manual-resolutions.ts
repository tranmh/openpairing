import type {
  KoBracketSlot,
  KoMatchResult,
  AdvanceResult,
  SlotWinner,
} from "./types";
import type { KoTeamMatchResult } from "./team-knockout";

/**
 * Stored format for arbiter-picked tiebreak winners.
 * Lives at `Round.koManualResolutions` (JSON).
 */
export interface ManualResolutionEntry {
  slotNumber: number;
  winnerId: string;
}

/**
 * Type-narrows a JSON value (Prisma's `Json` type) into the expected shape.
 * Returns null if the input doesn't conform — caller treats null as "no
 * manual resolutions stored", same as if the column were null.
 */
export function parseResolutions(raw: unknown): ManualResolutionEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ManualResolutionEntry[] = [];
  for (const e of raw) {
    if (
      typeof e === "object" &&
      e !== null &&
      typeof (e as { slotNumber?: unknown }).slotNumber === "number" &&
      typeof (e as { winnerId?: unknown }).winnerId === "string"
    ) {
      const obj = e as { slotNumber: number; winnerId: string };
      out.push({ slotNumber: obj.slotNumber, winnerId: obj.winnerId });
    }
  }
  return out;
}

/**
 * Level matches with a withdrawn player or team: decided by walkover, as
 * everywhere else in the bracket ("withdrawn = walkover"; FIDE C.05 / the
 * World Cup regulations: a player who withdraws loses the match). The other
 * side wins; no tiebreak game is paired with a withdrawn player. Both sides
 * withdrawn: side A is named the winner only so the match is decided — the
 * next round leaves its slot empty (a withdrawn advancer is not paired).
 * Returned as resolution entries for `applyManualResolutions` /
 * `applyManualTeamResolutions` / `resolveTiedResults`; never stored.
 */
export function withdrawnTieWalkovers<M>(
  tiedMatches: readonly M[],
  sides: (match: M) => { slotNumber: number; aId: string; bId: string },
  isWithdrawn: (id: string) => boolean,
): ManualResolutionEntry[] {
  const out: ManualResolutionEntry[] = [];
  for (const m of tiedMatches) {
    const { slotNumber, aId, bId } = sides(m);
    const aOut = isWithdrawn(aId);
    const bOut = isWithdrawn(bId);
    if (!aOut && !bOut) continue;
    out.push({ slotNumber, winnerId: aOut && !bOut ? bId : aId });
  }
  return out;
}

/**
 * The level matches of a chain's latest round in which no game was played:
 * every game of the slot there is a DOUBLE_FORFEIT (neither player appeared,
 * FIDE Laws Art. 6.7.1: each loses that game). 0–0 is not a sporting tie, so
 * no tiebreak game is paired automatically: the arbiter decides who goes
 * through (KO_MATCH_TIED → the manual pick), as the event's regulations say.
 */
export function unplayedTiedSlots(
  tiedSlots: readonly number[],
  tailPairings: readonly { koBracketSlot: number | null; blackPlayerId: string | null; result: string }[],
): Set<number> {
  const out = new Set<number>();
  for (const slot of tiedSlots) {
    const games = tailPairings.filter((p) => p.koBracketSlot === slot && p.blackPlayerId !== null);
    if (games.length > 0 && games.every((p) => p.result === "DOUBLE_FORFEIT")) out.add(slot);
  }
  return out;
}

/**
 * Convert tied aggregate match results into decisive ones using stored
 * manual resolutions (`Round.koManualResolutions`). Pure and
 * order-preserving: each tied match whose `slotNumber` has a matching
 * resolution gets the resolved winner's aggregate score bumped by 0.5, so
 * every downstream consumer (advancement, tied-match detection, champion
 * detection, grand-final dispatch) sees a decisive result attributed to the
 * correct slot. Decisive matches and unresolved ties pass through untouched.
 *
 * Used by the DOUBLE_ELIMINATION dispatch, which aggregates whole rounds at
 * a time (W/L brackets, grand final, reset) instead of going through
 * `advancePlayers` + `applyManualResolutions`.
 */
export function resolveTiedResults(
  matchResults: KoMatchResult[],
  raw: unknown,
): KoMatchResult[] {
  const resolutions = parseResolutions(raw);
  if (!resolutions || resolutions.length === 0) return matchResults;

  return matchResults.map((m) => {
    if (m.playerAScore !== m.playerBScore) return m;
    const pick = resolutions.find((r) => r.slotNumber === m.slotNumber);
    if (!pick) return m;
    if (pick.winnerId === m.playerAId) {
      return { ...m, playerAScore: m.playerAScore + 0.5 };
    }
    if (pick.winnerId === m.playerBId) {
      return { ...m, playerBScore: m.playerBScore + 0.5 };
    }
    // Resolution refers to a player not in this match — ignore (defensive).
    return m;
  });
}

/**
 * Apply arbiter-picked winners to an `AdvanceResult` from `advancePlayers`,
 * mutating it in-place: each tied match whose `slotNumber` matches a
 * resolution entry is removed from `tiedMatches` and pushed onto the
 * decisive arrays.
 *
 * NOTE: resolved winners are APPENDED, so the flat `winners` array is NOT
 * aligned with the original match-result order. Consumers needing slot
 * attribution must read `winnersBySlot` (each entry carries its
 * `slotNumber`), never zip `winners[i]` positionally.
 */
export function applyManualResolutions(
  advanced: AdvanceResult,
  raw: unknown,
): void {
  const resolutions = parseResolutions(raw);
  if (!resolutions || resolutions.length === 0) return;

  const remaining: KoMatchResult[] = [];
  for (const tied of advanced.tiedMatches) {
    const pick = resolutions.find((r) => r.slotNumber === tied.slotNumber);
    if (!pick) {
      remaining.push(tied);
      continue;
    }
    const winnerId =
      pick.winnerId === tied.playerAId ? tied.playerAId :
      pick.winnerId === tied.playerBId ? tied.playerBId : null;
    if (winnerId === null) {
      // Resolution refers to a player not in this match — ignore (defensive).
      remaining.push(tied);
      continue;
    }
    const loserId =
      winnerId === tied.playerAId ? tied.playerBId : tied.playerAId;
    advanced.winners.push(winnerId);
    advanced.losers.push(loserId);
    advanced.winnersBySlot.push({ slotNumber: tied.slotNumber, winnerId });
    advanced.nextSlots.push({
      slotNumber: advanced.nextSlots.length + 1,
      playerId: winnerId,
      seed: 0,
    } satisfies KoBracketSlot);
  }
  advanced.tiedMatches = remaining;
}

/**
 * Team variant: same shape, home/away terminology. Like the individual
 * variant, resolved winners are APPENDED to the flat `winners` array —
 * consumers needing slot attribution must read `winnersBySlot`.
 */
export function applyManualTeamResolutions(
  advanced: {
    winners: string[];
    losers: string[];
    winnersBySlot: SlotWinner[];
    nextSlots: KoBracketSlot[];
    tiedMatches: KoTeamMatchResult[];
  },
  raw: unknown,
): void {
  const resolutions = parseResolutions(raw);
  if (!resolutions || resolutions.length === 0) return;

  const remaining: KoTeamMatchResult[] = [];
  for (const tied of advanced.tiedMatches) {
    const pick = resolutions.find((r) => r.slotNumber === tied.slotNumber);
    if (!pick) {
      remaining.push(tied);
      continue;
    }
    const winnerId =
      pick.winnerId === tied.homeTeamId ? tied.homeTeamId :
      pick.winnerId === tied.awayTeamId ? tied.awayTeamId : null;
    if (winnerId === null) {
      remaining.push(tied);
      continue;
    }
    const loserId =
      winnerId === tied.homeTeamId ? tied.awayTeamId : tied.homeTeamId;
    advanced.winners.push(winnerId);
    advanced.losers.push(loserId);
    advanced.winnersBySlot.push({ slotNumber: tied.slotNumber, winnerId });
    advanced.nextSlots.push({
      slotNumber: advanced.nextSlots.length + 1,
      playerId: winnerId,
      seed: 0,
    } satisfies KoBracketSlot);
  }
  advanced.tiedMatches = remaining;
}
