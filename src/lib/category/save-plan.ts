/**
 * The categories PUT as row operations (D6.3): which stored `CategoryConfig`
 * row each sent category is, so its prizes (`prizeAmounts`) stay with it.
 *
 * Identity, in this order:
 * 1. the row `id` the client sends (the settings form and the MCP tool get it
 *    from the GET) — a rename, a type change (AGE → AGE_MIN) or a reorder
 *    keeps the row and its prizes;
 * 2. for a category sent without an id (older clients, scripts): the stored
 *    row of the same type and name not yet taken by another sent category.
 *    An id that names no stored row of this tournament (deleted meanwhile in
 *    another tab, or foreign) is treated as no id.
 *
 * A sent category without a match is created; a stored row nobody matched is
 * deleted, and its prizes with it (`deleted` lists them for the audit and the
 * answer). A category sent with `prizeAmounts` takes them; without, it keeps
 * the matched row's prizes (none for a new one).
 */

export interface StoredCategoryRow {
  id: string;
  type: string;
  name: string;
  prizeAmounts: readonly number[] | null;
}

export interface SentCategory {
  id?: string;
  type: string;
  name: string;
  prizeAmounts?: readonly number[];
}

export interface CategorySavePlan<T extends SentCategory> {
  /** Stored rows written in place: `item` is what the client sent. */
  updates: { id: string; item: T; prizeAmounts: number[]; renamed: boolean }[];
  creates: { item: T; prizeAmounts: number[] }[];
  /** Stored rows no sent category matched: deleted with their prizes. */
  deleted: { id: string; type: string; name: string; prizeAmounts: number[] }[];
}

export function planCategorySave<T extends SentCategory>(
  stored: readonly StoredCategoryRow[],
  sent: readonly T[],
): CategorySavePlan<T> {
  const byId = new Map(stored.map((row) => [row.id, row]));
  const taken = new Set<string>();
  const match: (StoredCategoryRow | undefined)[] = sent.map(() => undefined);

  sent.forEach((item, i) => {
    const row = item.id === undefined ? undefined : byId.get(item.id);
    if (row && !taken.has(row.id)) {
      taken.add(row.id);
      match[i] = row;
    }
  });
  sent.forEach((item, i) => {
    if (match[i]) return;
    const row = stored.find((r) => !taken.has(r.id) && r.type === item.type && r.name === item.name);
    if (row) {
      taken.add(row.id);
      match[i] = row;
    }
  });

  const plan: CategorySavePlan<T> = { updates: [], creates: [], deleted: [] };
  sent.forEach((item, i) => {
    const row = match[i];
    const prizeAmounts = [...(item.prizeAmounts ?? row?.prizeAmounts ?? [])];
    if (row) {
      plan.updates.push({ id: row.id, item, prizeAmounts, renamed: row.type !== item.type || row.name !== item.name });
    } else {
      plan.creates.push({ item, prizeAmounts });
    }
  });
  for (const row of stored) {
    if (!taken.has(row.id)) {
      plan.deleted.push({ id: row.id, type: row.type, name: row.name, prizeAmounts: [...(row.prizeAmounts ?? [])] });
    }
  }
  return plan;
}
