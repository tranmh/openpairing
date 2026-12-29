import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Static-analysis guard for the "Tournament-DWZ stays frozen" info banner.
 *
 * The banner explains "this edit changes the *current* rating; the frozen
 * Tournament-DWZ used by pairings/tiebreaks is unaffected." That message
 * only makes sense when *editing* an existing player. For the *Add player*
 * flow on a tournament with rounds (a late entry), the API actually
 * populates `ratingNationalAtStart` from the entered values at insert
 * (current = start at that moment), so the banner would mislead.
 *
 * Therefore the banner must be gated on `isEdit`, plus either `hasRounds`
 * or an already-frozen atStart rating (`hasFrozenAtStart`) — the latter keeps
 * the re-freeze escape hatch visible when all rounds were deleted but the
 * frozen Tournament-DWZ survived (arbiter feedback item 8 gap).
 *
 * See ~/.claude/plans/tingly-orbiting-starlight.md.
 */

const source = readFileSync(
  join(__dirname, "..", "player-form.tsx"),
  "utf-8",
);

describe("player-form.tsx ratingFrozenForPairing banner", () => {
  it("uses the ratingFrozenForPairing i18n key", () => {
    expect(source).toContain('tc("ratingFrozenForPairing")');
  });

  it("is gated on showFreezeControls — never shown for Add player", () => {
    // The banner render must sit behind the shared showFreezeControls guard,
    // and that guard must require isEdit AND (hasRounds OR hasFrozenAtStart).
    // isEdit keeps it off the Add-player flow; the hasFrozenAtStart branch
    // keeps the re-freeze escape hatch alive after all rounds are deleted.
    const idx = source.indexOf('tc("ratingFrozenForPairing")');
    expect(idx).toBeGreaterThan(-1);
    const window = source.slice(Math.max(0, idx - 250), idx);
    expect(window).toMatch(/showFreezeControls/);
    expect(source).toMatch(
      /const showFreezeControls = isEdit && \(hasRounds \|\| hasFrozenAtStart\)/,
    );
  });
});
