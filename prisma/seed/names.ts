/**
 * How the seed names what it creates (docs/plans/offline-single-binary.md,
 * Phase 2c, "Wording: DEMO, for good"): every tournament, event and rating
 * list the seed writes starts with `SEED_NAME_PREFIX`, every public slug it
 * chooses with `SEED_SLUG_PREFIX` — in `npm run seed` as much as in the
 * offline binary's "load demo tournaments". One seed, one wording.
 *
 * Pure and dependency-free: e2e specs and scripts that look a seed
 * tournament up by name or slug import it from here.
 */

/** The first word of every seeded tournament, event and rating-list name. */
export const SEED_NAME_PREFIX = "DEMO ";

/** The first word of every public slug the seed sets itself (the rest follow from the name). */
export const SEED_SLUG_PREFIX = "demo-";

/**
 * The prefix an earlier seed wrote (until 2026-12). `npm run seed` still
 * deletes the rows an old seed left behind under it, so a developer's
 * database never holds two generations side by side.
 */
export const LEGACY_SEED_NAME_PREFIX = "TEST ";

/** A seeded name: `seedName("Swiss Completed")` → "DEMO Swiss Completed". */
export function seedName(rest: string): string {
  return `${SEED_NAME_PREFIX}${rest}`;
}

/** A slug the seed sets itself: `seedSlug("swiss-completed")` → "demo-swiss-completed". */
export function seedSlug(rest: string): string {
  return `${SEED_SLUG_PREFIX}${rest}`;
}
