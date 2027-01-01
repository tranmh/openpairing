import { MAIN_TOURNAMENT } from "@/lib/main-tournament/where";
import { db } from "@/lib/db";
import { normalizeArbiterName } from "@/lib/arbiter/normalize";
import type { Prisma } from "@/generated/prisma/client";
import { REAL_TOURNAMENT } from "@/lib/test-copy";

/**
 * Discriminated input for the arbiter tournament-set computation.
 * - canonical: a claimed User profile — union createdById + claimed-alias matches.
 * - stub: an unclaimed ArbiterAlias — only events whose chiefArbiter normalises
 *   to the alias key.
 */
export type ArbiterScope =
  | { kind: "canonical"; userId: string }
  | { kind: "stub"; aliasId: string };

/**
 * Build the Prisma WHERE clause that selects the tournaments belonging to an
 * arbiter scope. Used by every public arbiter endpoint and the page server
 * component to keep the set definition in one place.
 *
 * Never a test copy (docs/plans/arbiter-flexibility.md, Phase 6): the arbiter
 * created it, so `createdById` alone would list and count the rehearsal.
 */
export async function getArbiterTournamentWhere(
  scope: ArbiterScope
): Promise<Prisma.TournamentWhereInput> {
  if (scope.kind === "canonical") {
    const aliases = await db.arbiterAlias.findMany({
      where: { userId: scope.userId },
      select: { rawNames: true, normalizedName: true },
    });
    const aliasNormalised = aliases.map((a) => a.normalizedName);
    const aliasRawNames = aliases.flatMap((a) => a.rawNames);

    if (aliasNormalised.length === 0) {
      return { createdById: scope.userId, ...REAL_TOURNAMENT, ...MAIN_TOURNAMENT };
    }

    return {
      OR: [
        { createdById: scope.userId },
        { chiefArbiter: { in: aliasRawNames } },
      ],
      ...REAL_TOURNAMENT, ...MAIN_TOURNAMENT,
    };
  }

  // stub
  const alias = await db.arbiterAlias.findUnique({
    where: { id: scope.aliasId },
    select: { rawNames: true, userId: true },
  });
  if (!alias || alias.userId) {
    // claimed aliases are never reached via stub scope; return a no-match clause
    return { id: "__never_match__" };
  }
  return { chiefArbiter: { in: alias.rawNames }, ...REAL_TOURNAMENT, ...MAIN_TOURNAMENT };
}

/**
 * Convenience: returns the deduped tournament-id set for the scope. Useful
 * when the consumer needs an `IN (...)` lookup somewhere else.
 */
export async function getArbiterTournamentIds(
  scope: ArbiterScope
): Promise<string[]> {
  const where = await getArbiterTournamentWhere(scope);
  const rows = await db.tournament.findMany({
    where,
    select: { id: true },
  });
  return Array.from(new Set(rows.map((r) => r.id)));
}

/**
 * Cheap arity helpers used by the canonical profile UI to reflect how many
 * extra events came from claimed aliases (the small "Also known as" panel
 * shows nothing if there are zero).
 */
export async function getArbiterAliasSummary(userId: string): Promise<{
  normalisedNames: string[];
  rawNames: string[];
  count: number;
}> {
  const aliases = await db.arbiterAlias.findMany({
    where: { userId },
    select: { normalizedName: true, rawNames: true },
    orderBy: { normalizedName: "asc" },
  });
  return {
    normalisedNames: aliases.map((a) => a.normalizedName),
    rawNames: aliases.flatMap((a) => a.rawNames),
    count: aliases.length,
  };
}

/**
 * Best-effort matcher used by the alias-suggestion endpoint. Compares the
 * user's display name to every unclaimed alias and returns those with a
 * normalised-form prefix or substring match.
 */
export function isFuzzyAliasCandidate(
  userName: string,
  aliasNormalisedName: string
): boolean {
  const normalised = normalizeArbiterName(userName);
  if (!normalised || !aliasNormalisedName) return false;
  if (normalised === aliasNormalisedName) return true;
  // tokenise both, accept if any token from the user's normalised form
  // appears in the alias key (or vice versa).
  const userTokens = new Set(normalised.split("-").filter((t) => t.length >= 3));
  const aliasTokens = new Set(
    aliasNormalisedName.split("-").filter((t) => t.length >= 3)
  );
  for (const t of userTokens) if (aliasTokens.has(t)) return true;
  return false;
}
