import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";

/**
 * M3 — round generation must not be reachable from a FOREIGN stage tab.
 *
 * In a pipeline the arbiter can open any stage's tab: a finished qualifier while
 * the bracket runs, or the bracket while the qualifier is still being played. The
 * three views render `stageAction ?? <generate buttons>` — and `stageAction` is
 * only set for the stage that owes a transition, so on every other tab the `??`
 * fell through and offered "Nächste Runde" / "Manuell paaren" / "Erste Runde
 * erzeugen". Pressing one does NOT generate into the tab on show: `POST /rounds`
 * stamps the round with whatever stage is ACTIVE. So the button generated an
 * invisible round into a different stage than the arbiter was looking at.
 *
 * These are real renders (`react-dom/server`), not source scans: the point is
 * that no generate control reaches the DOM, and the `??` chain is exactly the
 * kind of expression a source scan reads as "guarded" while it is not.
 * `useTranslations()` returns the KEY (src/test/setup-intl.ts), so the
 * assertions are about `pairing.*` keys.
 */

// Its timer reads `document`; the harness has none.
vi.mock("@/components/pairing/use-page-refresh", () => ({ usePageRefresh: () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { PairingsView } from "../pairings-view";
import { TeamPairingsView } from "../team-pairings-view";
import { KnockoutView } from "../knockout-view";

const ROUNDS = [
  { id: "r1", roundNumber: 1, status: "COMPLETED" },
  { id: "r2", roundNumber: 2, status: "COMPLETED" },
] as never;

function swiss(props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    <PairingsView
      tournamentId="t1"
      tournamentType="SWISS"
      totalRounds={9}
      initialRounds={ROUNDS}
      sortingDisplay="NATIONAL_RATING"
      {...props}
    />,
  );
}

function team(props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    <TeamPairingsView
      tournamentId="t1"
      tournamentType="SWISS_TEAM"
      totalRounds={9}
      initialRounds={ROUNDS}
      sortingDisplay="NATIONAL_RATING"
      {...props}
    />,
  );
}

function bracket(props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    <KnockoutView
      tournamentId="t1"
      initialRounds={[]}
      initialPairings={[]}
      {...props}
    />,
  );
}

describe("PairingsView", () => {
  it("offers generate + pair-manually on the ACTIVE stage's tab (unchanged)", () => {
    const html = swiss();
    expect(html).toContain("pairing.nextRound");
    expect(html).toContain("pairing.pairManually");
  });

  it("renders NEITHER control once the viewed stage is not the active one", () => {
    const html = swiss({ generationSuppressed: true });
    expect(html).not.toContain("pairing.nextRound");
    expect(html).not.toContain("pairing.pairManually");
    // The rest of the view is untouched — this is a read surface, not a blank page.
    expect(html).toContain("pairing.checklist");
  });

  it("a stageAction still wins over suppression (the CTA's own tab)", () => {
    const html = swiss({
      generationSuppressed: true,
      stageAction: <button type="button">CLOSE-STAGE-CTA</button>,
    });
    expect(html).toContain("CLOSE-STAGE-CTA");
    expect(html).not.toContain("pairing.nextRound");
  });

  it("suppression is off by default, so a classic tournament is unchanged", () => {
    expect(swiss()).toBe(swiss({ generationSuppressed: false }));
  });
});

describe("TeamPairingsView", () => {
  it("offers the generate button on the active tab", () => {
    expect(team()).toContain("pairing.generateRound");
  });

  it("renders no generate button on a foreign stage tab", () => {
    const html = team({ generationSuppressed: true });
    expect(html).not.toContain("pairing.generateRound");
    expect(html).not.toContain("pairing.generateAllRounds");
  });
});

describe("KnockoutView", () => {
  it("offers the first-round button when the bracket is the active stage", () => {
    expect(bracket()).toContain("pairing.generateFirstRound");
  });

  it("renders no generate button while a different stage's tab is open", () => {
    const html = bracket({ generationSuppressed: true });
    expect(html).not.toContain("pairing.generateFirstRound");
    expect(html).not.toContain("pairing.generateNextRound");
  });
});

describe("round budget is the STAGE's, not the pipeline's", () => {
  // `Tournament.rounds` is the sum over all stages. The view's round list is
  // filtered to one stage, so comparing its length against the sum keeps
  // "generate next round" enabled long after that stage is full — the arbiter
  // gets a round the stage was never meant to have.

  /** `disabled=""` on the button whose label contains `key` (React's rendering). */
  function buttonDisabled(html: string, key: string): boolean {
    const at = html.indexOf(key);
    expect(at, `no button labelled ${key}`).toBeGreaterThan(-1);
    const open = html.lastIndexOf("<button", at);
    return html.slice(open, at).includes('disabled=""');
  }

  it("PairingsView disables BOTH generation buttons once the stage's budget is spent", () => {
    // Two rounds played, the stage plans two — nothing left to generate here,
    // even though the pipeline as a whole plans nine.
    const full = swiss({ stageRoundBudget: 2 });
    expect(buttonDisabled(full, "pairing.nextRound")).toBe(true);
    expect(buttonDisabled(full, "pairing.pairManually")).toBe(true);
  });

  it("…and keeps them enabled while the stage still has rounds to play", () => {
    const open = swiss({ stageRoundBudget: 5 });
    expect(buttonDisabled(open, "pairing.nextRound")).toBe(false);
    expect(buttonDisabled(open, "pairing.pairManually")).toBe(false);
  });

  it("without the prop the pipeline-wide totalRounds is used (classic behavior)", () => {
    expect(buttonDisabled(swiss({ totalRounds: 2 }), "pairing.nextRound")).toBe(true);
    expect(buttonDisabled(swiss({ totalRounds: 9 }), "pairing.nextRound")).toBe(false);
  });

  it("TeamPairingsView honours the stage budget too", () => {
    expect(buttonDisabled(team({ stageRoundBudget: 2 }), "pairing.generateRound")).toBe(true);
    expect(buttonDisabled(team({ stageRoundBudget: 5 }), "pairing.generateRound")).toBe(false);
  });
});

// The page's side (suppression from viewed ≠ active stage, the stage budget, every
// branch): src/app/(dashboard)/tournaments/[id]/pairings/__tests__/pairings-stage-wiring.test.ts.
