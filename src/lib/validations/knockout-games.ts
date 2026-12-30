import { z } from "zod";
import { ARMAGEDDON_SECONDS } from "@/lib/knockout/armageddon-bid";
import { MAX_KO_GAMES, ROUND_GAMES_KEY } from "@/lib/knockout/round-games";

/** Body of `PUT …/knockout-games`: the games per match of one round; `confirm` after the warning. */
export const knockoutGamesSchema = z.object({
  round: z.string().regex(ROUND_GAMES_KEY),
  games: z.number().int().min(1).max(MAX_KO_GAMES),
  confirm: z.boolean().optional(),
});

/** Body of `PUT …/bracket-starts`: who starts in the upper bracket of a split start; null = by the seeding again. */
export const bracketStartsSchema = z.object({ upper: z.array(z.string().min(1).max(64)).max(1000).nullable() });

const seconds = z.number().int().min(ARMAGEDDON_SECONDS.minBid).max(ARMAGEDDON_SECONDS.max);
const id = z.string().min(1).max(64);

/** A player's own bid (`playerId`: which of the visitor's players, when both sides are theirs). */
export const armageddonBidSchema = z.object({ pairingId: id, playerId: id, seconds });

/** The arbiter enters a player's bid, or has both bid again. */
export const arbiterBidSchema = z.union([armageddonBidSchema.strict(), z.object({ pairingId: id, clear: z.literal(true) }).strict()]);
