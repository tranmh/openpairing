// Single source of truth for "is this tournament publicly visible?".
//
// Every public surface — the resolver chokepoint (resolve-tournament.ts),
// listing/aggregation queries (directory, map, RSS/ICS, stats, activity,
// landing loaders) — must apply this so a DRAFT tournament never leaks. Raw
// SQL cannot inherit a Prisma `where`, so PUBLISHED_SQL_FRAGMENT is provided
// for the hand-written $queryRaw blocks in src/lib/landing/loaders.ts.
//
// A DRAFT tournament is unavailable on ALL public URLs (404 for everyone).
// Owners preview and publish from the authed dashboard (/tournaments/[id]).

import type { Prisma } from "@/generated/prisma/client";

/**
 * Prisma `where` fragment: only PUBLISHED tournaments, never a test copy.
 *
 * A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is forced to DRAFT,
 * so the visibility alone already hides it; `isTestCopy: false` is the second,
 * independent guard that keeps it invisible even if its visibility ever
 * changed.
 */
export const PUBLISHED_TOURNAMENT_WHERE = {
  visibility: "PUBLISHED",
  isTestCopy: false,
} satisfies Prisma.TournamentWhereInput;

/**
 * SQL predicate for raw queries. Assumes the Tournament table is aliased as
 * `alias` (pass the alias used in the query, e.g. "t"). Returns e.g.
 * `("t"."visibility" = 'PUBLISHED' AND "t"."isTestCopy" = false)`.
 */
export function publishedSqlFragment(alias: string): string {
  return `("${alias}"."visibility" = 'PUBLISHED' AND "${alias}"."isTestCopy" = false)`;
}
