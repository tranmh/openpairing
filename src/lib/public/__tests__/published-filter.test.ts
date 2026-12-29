import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PUBLISHED_TOURNAMENT_WHERE,
  publishedSqlFragment,
} from "../published-filter";

describe("published-filter", () => {
  test("PUBLISHED_TOURNAMENT_WHERE selects only PUBLISHED real tournaments", () => {
    // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is always DRAFT;
    // the flag is a second, independent guard on every public surface.
    expect(PUBLISHED_TOURNAMENT_WHERE).toEqual({ visibility: "PUBLISHED", isTestCopy: false });
  });

  test("publishedSqlFragment renders an aliased predicate", () => {
    expect(publishedSqlFragment("t")).toBe(
      `("t"."visibility" = 'PUBLISHED' AND "t"."isTestCopy" = false)`,
    );
  });
});

// The landing loaders use hand-written $queryRaw that CANNOT inherit a Prisma
// `where`. This guard fails loudly if either raw block loses its visibility
// predicate — the exact regression that would leak DRAFT tournaments into the
// public leaderboards / timeseries.
describe("landing raw-SQL visibility guard", () => {
  const loaders = readFileSync(
    join(__dirname, "../../landing/loaders.ts"),
    "utf-8",
  );

  test("leaderboards CTE filters both colour branches on visibility", () => {
    const occurrences = loaders.match(/t\."visibility" = 'PUBLISHED'/g) ?? [];
    // Two Pairing branches (white/black) + the name_events subquery = 3.
    expect(occurrences.length).toBeGreaterThanOrEqual(3);
  });

  test("tournament timeseries filters on visibility", () => {
    expect(loaders).toMatch(/"visibility" = 'PUBLISHED'/);
  });

  test("every raw visibility predicate also skips test copies", () => {
    // Prefix (alias) of each predicate, e.g. `t.` or `` — the moved-out
    // rule's own `mo_t.` filter is about the other row's tournament.
    const prefixes = (re: RegExp) =>
      [...loaders.matchAll(re)].map((m) => m[1]).filter((p) => p !== "mo_t.");
    const visibility = prefixes(/(\w*\.?)"visibility" = 'PUBLISHED'/g);
    const testCopy = prefixes(/(\w*\.?)"isTestCopy" = false/g);
    expect(visibility.length).toBeGreaterThanOrEqual(4);
    expect(testCopy).toEqual(visibility);
  });
});
