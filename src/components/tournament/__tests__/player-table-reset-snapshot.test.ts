import { describe, it, expect } from "vitest";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources } from "@/test/read-component-sources";

/**
 * Static-analysis guard for the "Reset Tournament-DWZ snapshot" recovery
 * button on the players page.
 *
 * The button is the recovery path for tournaments stuck in a leaked-atStart
 * state (the bug fixed in rounds/route.ts where an eager pre-preflight
 * snapshot wrote atStart=0 with no rollback). The button MUST:
 *   1. Only render when no real round exists (`!hasRounds`) AND at least
 *      one player has a non-NULL atStart (`hasFrozenSnapshot`). Showing
 *      it mid-tournament would let an arbiter wipe the binding snapshot.
 *   2. POST to the reset endpoint with the tournament id.
 *   3. Refresh the local player state on success so the user sees the
 *      cleared atStart immediately.
 */

const source = readComponentSources("src/components/tournament/player-table.tsx");

describe("Reset Tournament-DWZ snapshot button", () => {
  it("computes hasFrozenSnapshot from any non-null atStart on a player", () => {
    expect(source).toMatch(
      /hasFrozenSnapshot[\s\S]{0,200}ratingNationalAtStart\s*!==\s*null/,
    );
    expect(source).toMatch(/ratingInternationalAtStart\s*!==\s*null/);
  });

  it("renders the button only when !hasRounds AND hasFrozenSnapshot", () => {
    // The conjunction order doesn't matter, but BOTH gates must be present.
    const triggerWindow = source.match(
      /\{[^{}]*hasRounds[^{}]*hasFrozenSnapshot[^{}]*&&[\s\S]{0,1200}?resetSnapshot[\s\S]{0,400}?AlertDialog/,
    );
    expect(triggerWindow).not.toBeNull();
    // Must be NEGATED hasRounds — `!hasRounds` (or the equivalent
    // `hasRounds === false` / `!Boolean(hasRounds)`).
    const trigger = triggerWindow![0];
    expect(trigger).toMatch(/!hasRounds|hasRounds\s*===\s*false/);
  });

  it("POSTs to the reset-rating-snapshot endpoint scoped to tournamentId", () => {
    // The handler (use-player-actions.ts) sends the request through
    // resetRatingSnapshot (player-table-api.ts).
    const handler = source.match(/async function handleResetSnapshot[\s\S]*?\n  \}/);
    expect(handler).not.toBeNull();
    expect(handler![0]).toMatch(/resetRatingSnapshot\(tournamentId\)/);
    const request = source.match(/export function resetRatingSnapshot[\s\S]*?\n\}/);
    expect(request).not.toBeNull();
    expect(request![0]).toMatch(
      /\/api\/tournaments\/\$\{tournamentId\}\/players\/reset-rating-snapshot/,
    );
    expect(request![0]).toMatch(/method:\s*"POST"/);
  });

  it("refreshes players and toasts on success / failure", () => {
    const handler = source.match(/async function handleResetSnapshot[\s\S]*?\n  \}/);
    expect(handler).not.toBeNull();
    expect(handler![0]).toContain("refreshPlayers()");
    expect(handler![0]).toMatch(/toast\.success/);
    expect(handler![0]).toMatch(/toast\.error/);
  });

  it("uses an AlertDialog confirmation, not a bare button", () => {
    // Mid-step before the destructive POST. Same pattern as ConvertType
    // and the bulk-deactivate confirm.
    const dialog = source.match(
      /resetSnapshotTitle[\s\S]{0,800}?resetSnapshotConfirm/,
    );
    expect(dialog).not.toBeNull();
    expect(dialog![0]).toMatch(/AlertDialogCancel/);
    expect(dialog![0]).toMatch(/AlertDialogAction/);
  });
});
