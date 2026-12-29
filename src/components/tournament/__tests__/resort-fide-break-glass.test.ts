import { describe, test, expect } from "vitest";
// Component entries expand to their extracted siblings (src/test/read-component-sources.ts).
import { readComponentSources } from "@/test/read-component-sources";

// R7 (source scan — no jsdom): the players page reacts to the resort route's
// 409 FIDE_MODE_LOCKED (random draw / re-rank after round 1 under FIDE mode)
// with the standard break-glass confirmation, re-sending with breakGlass.
describe("player-table resort under FIDE mode", () => {
  const src = readComponentSources("src/components/tournament/player-table.tsx");

  // Behaviour (lock -> callback with the body, confirm -> same body +
  // breakGlass) is covered in resort-actions.test.ts; this only pins that the
  // players page routes its resort requests through it and renders the dialog.
  test("routes resort requests through createResortActions and renders the break-glass dialog", () => {
    expect(src).toContain("createResortActions(");
    expect(src).toContain("<FideModeBreakGlassDialog");
    expect(src).toContain("blockedStartingRankChange");
    expect(src).toContain("resortActions.confirmBreakGlass(");
  });
});
