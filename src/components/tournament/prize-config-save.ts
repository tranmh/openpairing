import { PRIZE_LIST_MAX, isValidPrizeAmount } from "@/lib/validations/prize";

export interface PrizeRow {
  place: number;
  amount: number;
}

/** The prizes of one category (D6.3), as the prizes PUT takes them. */
export interface CategoryPrizeRow {
  categoryId: string;
  amounts: number[];
}

/**
 * The amounts typed for a category ("100; 50", "100,50; 25"): semicolons
 * separate the prizes, a comma or a point is the decimal mark. Empty text =
 * no prize. Null when a part is not an amount, is negative, has more than 2
 * decimals, is above `PRIZE_AMOUNT_MAX`, is higher than the prize before it
 * (category prizes go highest first), or there are more than
 * `PRIZE_LIST_MAX` prizes — the rule of the API (`validations/prize.ts`).
 */
export function parseCategoryAmounts(text: string): number[] | null {
  const trimmed = text.trim();
  if (trimmed === "") return [];
  const parts = trimmed.split(";").map((p) => p.trim());
  const amounts: number[] = [];
  for (const part of parts) {
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(part)) return null;
    const amount = Number(part.replace(",", "."));
    if (!isValidPrizeAmount(amount)) return null;
    if (amounts.length > 0 && amount > amounts[amounts.length - 1]) return null;
    amounts.push(amount);
  }
  return amounts.length > PRIZE_LIST_MAX ? null : amounts;
}

/** The text field's value for stored amounts: "100; 50". */
export function formatCategoryAmounts(amounts: readonly number[]): string {
  return amounts.join("; ");
}

export type SaveResult =
  | { ok: true; data: PrizeRow[] }
  | { ok: false; message: string };

export async function savePrizeConfig(
  tournamentId: string,
  prizes: PrizeRow[],
  fetchImpl: typeof fetch = fetch,
  /** Optional: the category prizes to save with the place prizes (D6.3). */
  categoryPrizes?: CategoryPrizeRow[],
): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/tournaments/${tournamentId}/prizes`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(categoryPrizes && categoryPrizes.length > 0 ? { prizes, categoryPrizes } : { prizes }),
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Network error",
    };
  }

  if (res.ok) {
    let data: PrizeRow[] = [];
    try {
      const raw = (await res.json()) as Array<{ place: number; amount: number }>;
      data = Array.isArray(raw)
        ? raw.map((p) => ({ place: p.place, amount: p.amount }))
        : [];
    } catch {
      data = [];
    }
    return { ok: true, data };
  }

  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body && typeof body.error === "string") message = body.error;
  } catch {
    // keep generic
  }
  return { ok: false, message };
}
