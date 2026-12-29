import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Static-analysis regression tests for the Tournament-DWZ snapshot wiring.
 *
 * The snapshot model has two halves:
 *   1. R1 generation freezes every player's live rating into atStart.
 *   2. Late-entry players (created after R1) get atStart populated at insert.
 *
 * "After R1" must be detected the same way the rest of the codebase does it —
 * by counting rounds with `status: { not: "PENDING" }`. PENDING is a
 * placeholder status used by import / restore; it does NOT mean a real round
 * has been committed. Counting all rounds (including PENDING) would falsely
 * trigger the late-entry snapshot for tournaments that have only a placeholder
 * round and aren't actually underway.
 *
 * See docs/plans/freeze-rating-at-tournament-start.md.
 *
 * Half 1 (the snapshot in the transaction of round 1, by every generator) is
 * checked on the recorded write logs of every round-creating transaction:
 * src/lib/pairing/round-generation/__tests__/persist-characterization/invariants.test.ts.
 */

const playersPostSource = readFileSync(
  join(__dirname, "..", "players", "route.ts"),
  "utf-8",
);

const playersBulkSource = readFileSync(
  join(__dirname, "..", "players", "bulk", "route.ts"),
  "utf-8",
);

const registrationApprovalSource = readFileSync(
  join(__dirname, "..", "registrations", "[registrationId]", "route.ts"),
  "utf-8",
);

const registrationBulkSource = readFileSync(
  join(__dirname, "..", "registrations", "bulk", "route.ts"),
  "utf-8",
);

// Both registration-approval routes (single + bulk) delegate Player-row
// construction — including the atStart snapshot fields — to this shared
// helper so they can't diverge again. See
// src/lib/registration/approve-player.ts and the bulk-vs-single approval
// bug it fixes.
const approvePlayerHelperSource = readFileSync(
  join(__dirname, "..", "..", "..", "..", "..", "lib", "registration", "approve-player.ts"),
  "utf-8",
);

const dashboardPageSource = readFileSync(
  join(
    __dirname,
    "..",
    "..",
    "..",
    "..",
    "(dashboard)",
    "tournaments",
    "[id]",
    "page.tsx",
  ),
  "utf-8",
);

describe("Late-entry snapshot in player creation routes", () => {
  // Each route must:
  //   1. Count NON-PENDING rounds (not all rounds).
  //   2. When that count > 0, populate atStart from the player's live rating.

  const NON_PENDING_COUNT_PATTERN =
    /round\.count\(\s*\{\s*where:\s*\{\s*tournamentId:\s*id,\s*status:\s*\{\s*not:\s*"PENDING"\s*\}\s*\}\s*\}\s*\)/;

  it("POST /players counts only non-PENDING rounds for the late-entry check", () => {
    expect(playersPostSource).toMatch(NON_PENDING_COUNT_PATTERN);
  });

  it("POST /players writes atStart when late-entry guard fires", () => {
    expect(playersPostSource).toContain("ratingNationalAtStart");
    expect(playersPostSource).toContain("ratingInternationalAtStart");
  });

  it("POST /players/bulk counts only non-PENDING rounds", () => {
    expect(playersBulkSource).toMatch(NON_PENDING_COUNT_PATTERN);
  });

  it("POST /players/bulk writes atStart when late-entry guard fires", () => {
    expect(playersBulkSource).toContain("ratingNationalAtStart");
    expect(playersBulkSource).toContain("ratingInternationalAtStart");
  });

  it("registration approval counts only non-PENDING rounds", () => {
    expect(registrationApprovalSource).toMatch(NON_PENDING_COUNT_PATTERN);
  });

  it("registration approval writes atStart when late-entry guard fires", () => {
    // Both approval routes build the Player row via the shared
    // buildApprovedPlayerData() helper (see approve-player.ts) rather than
    // inlining the atStart fields themselves — assert the delegation AND
    // that the helper itself still writes atStart.
    expect(registrationApprovalSource).toContain("buildApprovedPlayerData");
    expect(approvePlayerHelperSource).toContain("ratingNationalAtStart");
    expect(approvePlayerHelperSource).toContain("ratingInternationalAtStart");
  });

  it("bulk registration approval counts only non-PENDING rounds", () => {
    expect(registrationBulkSource).toMatch(NON_PENDING_COUNT_PATTERN);
  });

  it("bulk registration approval writes atStart when late-entry guard fires", () => {
    expect(registrationBulkSource).toContain("buildApprovedPlayerData");
    expect(approvePlayerHelperSource).toContain("ratingNationalAtStart");
    expect(approvePlayerHelperSource).toContain("ratingInternationalAtStart");
  });
});

describe("'tournament running' predicate consistency", () => {
  // The freeze model and the ConvertType guard share one question: "has a real
  // (non-PENDING) round been generated?". The API late-entry / late-rating /
  // pairing routes all gate on `status: { not: "PENDING" }` (already covered
  // above). The dashboard pages and the convertType API guard previously
  // counted PENDING rows too, which is wrong: a TRF-imported tournament with
  // only PENDING placeholders is NOT running.

  // The convertType guard (only non-PENDING rounds are "started") is driven
  // through the handler: route-characterization/tournament-convert-before-r1
  // ("only PENDING rounds count as 'before round 1'").

  it("dashboard tournament page drives ConvertType hasRounds from non-PENDING rounds", () => {
    // The query/check that feeds `hasRounds={...}` on ConvertTypeButton must
    // exclude PENDING rounds — otherwise an imported-but-not-started
    // tournament hides the conversion button forever.
    expect(dashboardPageSource).toMatch(
      /status:\s*\{\s*not:\s*"PENDING"\s*\}|status\s*!==\s*"PENDING"/,
    );
  });
});
