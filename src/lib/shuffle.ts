/**
 * Fisher–Yates shuffle — the single shared implementation. Previously
 * copy-pasted in the rounds route (rrSortOrder "random"), team sort,
 * WAM group assignment, and knockout seeding.
 */

/** Shuffles `items` in place and returns it. */
export function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** Returns a shuffled copy, leaving the input untouched. */
export function shuffled<T>(items: readonly T[]): T[] {
  return shuffleInPlace([...items]);
}
