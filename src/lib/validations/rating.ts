import { z } from "zod";

/**
 * The highest rating a player can be entered with. 0 is "unrated". No Elo or
 * DWZ has come near 3000 (the FIDE record is 2882); the TRF16 rating field
 * has four digits. 4000 leaves room for every real list (online ratings of
 * an imported Lichess event included) and refuses a typo such as 25000 (an
 * extra zero) that would seed the player first and skew every rating figure.
 */
export const MAX_RATING = 4000;

/** A national or international rating: a whole number 0..{@link MAX_RATING}, 0 = unrated. */
export const ratingSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_RATING, `A rating is at most ${MAX_RATING} (0 = unrated)`)
  .default(0);
