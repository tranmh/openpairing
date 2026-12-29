import type { CategoryKind } from "@/lib/category/predicate";

export interface CategoryItem {
  /** The stored row (from the GET / page): a rename or a type change keeps
   *  its prizes. Omitted for a category added in the form. */
  id?: string;
  type: CategoryKind;
  name: string;
  maxValue: number;
  /** Optional inclusive lower bound for RATING / GRADE ranges. */
  minValue?: number | null;
  priority: number;
  /** Optional gender modifier — "F", "M", or null/undefined for no filter. */
  genderFilter?: "F" | "M" | null;
}

/** A stored row as the PUT answers it. */
export interface SavedCategory extends CategoryItem {
  id: string;
  prizeAmounts: number[];
}

export type SaveResult = { ok: true; saved: SavedCategory[] } | { ok: false; message: string };

export async function saveCategoryConfig(
  tournamentId: string,
  categories: CategoryItem[],
  fetchImpl: typeof fetch = fetch,
): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/tournaments/${tournamentId}/categories`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ categories }),
    });
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Network error",
    };
  }

  if (res.ok) {
    let saved: SavedCategory[] = [];
    try {
      const body: unknown = await res.json();
      if (Array.isArray(body)) saved = body as SavedCategory[];
    } catch {
      // an answer without rows: the next save matches by type and name
    }
    return { ok: true, saved };
  }

  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body && typeof body.error === "string") message = body.error;
  } catch {
    // keep generic message
  }
  return { ok: false, message };
}
