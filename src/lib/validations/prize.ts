import { z } from "zod";

/**
 * Prize amounts (place and category prizes, one rule): finite (Zod refuses
 * Infinity / NaN), 0 or more, at most 2 decimal places (cents; a third
 * decimal is refused, not rounded: the amount is printed as typed), and at
 * most 10,000,000 — far above any chess prize, and small enough that the
 * cent arithmetic of the split (`src/lib/prizes/calculator.ts`, amounts ×
 * 100 × players) stays an exact integer. Stored amounts outside the rule
 * (written before it) still load and are paid as stored.
 */
export const PRIZE_AMOUNT_MAX = 10_000_000;
/** Prizes per list (place prizes; the prizes of one category): place ≤ 100 of a field of ≤ 500. */
export const PRIZE_LIST_MAX = 100;

/** At most 2 decimal places, tolerant of binary fractions (0.1 + 0.2). */
export function hasAtMostTwoDecimals(amount: number): boolean {
  const cents = amount * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

/** Whether a typed amount meets the rule above (the forms use it). */
export function isValidPrizeAmount(amount: number): boolean {
  return Number.isFinite(amount) && amount >= 0 && amount <= PRIZE_AMOUNT_MAX && hasAtMostTwoDecimals(amount);
}

export const prizeAmountSchema = z
  .number()
  .min(0)
  .max(PRIZE_AMOUNT_MAX)
  .refine(hasAtMostTwoDecimals, { message: "A prize amount has at most 2 decimal places" });

export const prizeConfigSchema = z.object({
  place: z.number().int().min(1).max(PRIZE_LIST_MAX),
  amount: prizeAmountSchema,
});

/**
 * The prizes of one category (D6.3, `CategoryConfig.prizeAmounts`): the 1st,
 * 2nd, … prize, highest first. Category prizes are handed out from the
 * highest amount down, so a later prize higher than an earlier one would go
 * to the better player: refused.
 */
export const categoryPrizeAmountsSchema = z
  .array(prizeAmountSchema)
  .max(PRIZE_LIST_MAX)
  .refine((amounts) => amounts.every((a, i) => i === 0 || a <= amounts[i - 1]), {
    message: "Category prizes must not increase from one place to the next",
  });

export const categoryPrizeSchema = z.object({
  categoryId: z.string().min(1),
  amounts: categoryPrizeAmountsSchema,
});

export const prizeConfigListSchema = z.object({
  // One amount per place: PrizeConfig is unique on (tournamentId, place), so a
  // repeated place made the replacing createMany fail (a 500, not a 400).
  prizes: z.array(prizeConfigSchema).max(PRIZE_LIST_MAX).refine(
    (items) => new Set(items.map((p) => p.place)).size === items.length,
    { message: "Each place may have only one prize" },
  ),
  /**
   * Optional: the prizes of the named categories (others keep theirs). An
   * empty `amounts` removes a category's prizes. An id of another tournament
   * or an unknown id is refused (400).
   */
  categoryPrizes: z
    .array(categoryPrizeSchema)
    .refine((items) => new Set(items.map((c) => c.categoryId)).size === items.length, {
      message: "Each category may appear only once",
    })
    .optional(),
});

export type CategoryPrizeEntry = z.infer<typeof categoryPrizeSchema>;
