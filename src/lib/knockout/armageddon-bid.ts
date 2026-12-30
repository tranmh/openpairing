/**
 * Bidding for Black in an Armageddon (docs/plans/knockout-live-tree.md). Both
 * players name, unseen by the other, the time they would play Black with. The
 * lower bid has Black with that time and the draw odds; White plays with the
 * full time. Equal bids: the lot decides. Pure, browser-safe.
 */

/** Limits of the full time, in seconds. A bid lies between `minBid` and the full time. */
export const ARMAGEDDON_SECONDS = { min: 30, max: 3600, minBid: 1 } as const;

export interface Bid {
  playerId: string;
  seconds: number;
}

/** "5:00". */
export function clockText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Seconds of "3:45", or whole minutes of "4"; null when it is neither. */
export function parseClock(text: string): number | null {
  const m = /^\s*(\d{1,3})(?::([0-5]\d))?\s*$/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null;
}

/** Whether `seconds` may be bid when the full time is `maxSeconds`. */
export function isBidAllowed(seconds: number, maxSeconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= ARMAGEDDON_SECONDS.minBid && seconds <= maxSeconds;
}

export interface BidOutcome {
  blackPlayerId: string;
  blackSeconds: number;
  /** Equal bids: `lot` named Black. */
  byLot: boolean;
}

/**
 * Who has Black once both bids are in; null before. `lot` (0 or 1) picks the
 * player on equal bids.
 */
export function bidOutcome(bids: readonly Bid[], players: readonly [string, string], lot: () => 0 | 1): BidOutcome | null {
  const [first, second] = players.map((id) => bids.find((b) => b.playerId === id));
  if (!first || !second) return null;
  const byLot = first.seconds === second.seconds;
  const black = byLot ? [first, second][lot()] : first.seconds < second.seconds ? first : second;
  return { blackPlayerId: black.playerId, blackSeconds: black.seconds, byLot };
}
