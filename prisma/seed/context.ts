/**
 * What the seed's writers share besides the Prisma client
 * (docs/plans/offline-single-binary.md, Phase 2c): where they log, and — in
 * the offline binary — how a row that nothing else owns gets its id.
 *
 * A *root* row is one no other seeded row owns: removing the roots removes
 * everything the seed made, since every other seeded row hangs on one of them
 * by a cascading foreign key (a tournament's players, rounds, games, images …;
 * a profile's badges; a rating list's entries). The offline binary records
 * each root's id before the row is written (`newRootId`), so a seed killed
 * half-way still leaves a complete list of what to remove. `npm run seed`
 * passes no `newRootId`: Prisma picks the ids, exactly as before.
 */

/** The models whose rows the seed creates as roots. */
export const SEED_ROOT_MODELS = [
  "tournament",
  "event",
  "user",
  "playerProfile",
  "arbiterAlias",
  "ratingList",
] as const;

export type SeedRootModel = (typeof SEED_ROOT_MODELS)[number];

export interface SeedWriteContext {
  log: (line: string) => void;
  /**
   * Offline only: a fresh id for a root row of `model`, recorded before the
   * row is written. Absent in `npm run seed` (Prisma's own id). When it is
   * set, the seed never updates or deletes a row it did not create: an upsert
   * of a root becomes a create (a clash fails the seed instead of taking over
   * somebody's row).
   */
  newRootId?: (model: SeedRootModel) => Promise<string>;
}

/** `{ id }` for a root row's create data: the recorded id offline, nothing (Prisma's default) otherwise. */
export async function rootId(
  ctx: Pick<SeedWriteContext, "newRootId">,
  model: SeedRootModel,
): Promise<{ id?: string }> {
  return ctx.newRootId ? { id: await ctx.newRootId(model) } : {};
}
