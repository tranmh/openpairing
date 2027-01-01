import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import React from "react";

/**
 * Byte-level DOM pin for the CLASSIC create-tournament wizard.
 *
 * Two jobs, both Phase-8 requirements (docs/plans/multi-stage-pipeline.md
 * §Phased PRs 8):
 *
 * 1. The `stage-config-fields.tsx` extraction is a PURE refactor — the
 *    round-robin and knockout config blocks of the format step must render
 *    exactly the markup they rendered when they were inline JSX. These
 *    snapshots were written BEFORE the extraction and must survive it
 *    unchanged.
 * 2. The multi-stage path only ever adds an ENTRY POINT to the classic flow.
 *    Phase 8 kept it hidden (`MULTI_STAGE_WIZARD_ENABLED = false`) and these
 *    snapshots proved the classic wizard was byte-identical. **Phase 9 flipped
 *    the flag** (multi-stage-flag.ts), which changes exactly one thing: the type
 *    step gained an eighth selectable card ("Mehrstufig"), so the type-step
 *    cells — the seven digest rows plus the `type step (SWISS)` card snapshot —
 *    were regenerated deliberately. That is the ONE intended diff of the
 *    switch-on; every other (type × step) cell still matches byte-for-byte, and
 *    `wizard-multi-stage.test.tsx` asserts flag-on/flag-off equality per cell so
 *    the claim is machine-checked rather than eyeballed.
 * 3. F-B3 (altbach-day follow-up) named every select trigger: the format and
 *    scoring steps' triggers gained an `aria-label` (the visible label's text)
 *    and the expected-participants input of the manual-round types its
 *    `<label for>`; those cells were regenerated deliberately. The diff was
 *    checked markup-against-markup: the added attributes are its only change.
 *
 * 4. The steps became basics, mode and stages, formats, registration, summary
 *    (docs/plans/one-tournament-stages-weights-profile.md, 3): every cell was
 *    regenerated deliberately.
 *
 * There is no jsdom/@testing-library in this repo (see convert-type-button.test.ts
 * header), so components are rendered with react-dom/server's
 * `renderToStaticMarkup` — enough for a DOM pin: hooks' initial state renders,
 * only effects and events don't run. The default tournament type is varied by
 * mocking `tournamentDefaults` through a getter (the wizard seeds RHF's
 * defaultValues from it), and the step by the wizard's documented `initialStep`
 * seam.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const defaultsOverride = { type: "SWISS" as string };
vi.mock("@/lib/validations/tournament", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/validations/tournament")>();
  return {
    ...actual,
    // A getter, not a static object: the wizard reads `tournamentDefaults` on
    // every render, so mutating `defaultsOverride` between renders is enough to
    // cover all seven types from a single test file.
    get tournamentDefaults() {
      return { ...actual.tournamentDefaults, type: defaultsOverride.type };
    },
  };
});

const ALL_TYPES = [
  "SWISS",
  "ROUND_ROBIN",
  "SWISS_TEAM",
  "RR_TEAM",
  "WAM",
  "KNOCKOUT",
  "KNOCKOUT_TEAM",
] as const;

const ALL_STEPS = ["basics", "type", "scoring", "registration", "review"] as const;

/**
 * Replace React's auto-generated `useId()` values (Base UI derives its
 * trigger/hidden-input ids from them) with stable sequential tokens.
 *
 * These ids encode a component's POSITION IN THE TREE, not anything the user or
 * a screen reader can observe: wrapping a block of JSX in a component — exactly
 * what the stage-config-fields extraction does — renumbers them even though the
 * rendered document is semantically identical. Every occurrence of one id
 * (`id=`, `for=`, `aria-labelledby=`, the `-hidden-input` suffix) is mapped to
 * the same token in first-appearance order, so label↔control wiring is still
 * fully pinned; only the arbitrary numbering is neutralized.
 */
function normalizeReactIds(html: string): string {
  const seen = new Map<string, string>();
  return html.replace(/base-ui-_[A-Za-z0-9_]+_/g, (match) => {
    if (!seen.has(match)) seen.set(match, `base-ui-id-${seen.size}`);
    return seen.get(match)!;
  });
}

async function renderWizard(type: string, step: (typeof ALL_STEPS)[number]): Promise<string> {
  const { TournamentWizard } = await import("../tournament-wizard");
  defaultsOverride.type = type;
  return normalizeReactIds(
    renderToStaticMarkup(React.createElement(TournamentWizard, { initialStep: step })),
  );
}

/** The step's own card, without the (type/step-independent) stepper and nav chrome. */
function cardOnly(html: string): string {
  const start = html.indexOf('<div class="bg-form-card">');
  // The card is the last element inside the first wrapper; cut at the nav row
  // that always follows it.
  const navIdx = html.indexOf(
    '<div style="display:flex;justify-content:space-between;margin-top:18px;gap:12px">',
  );
  expect(start, "form card must be present").toBeGreaterThan(-1);
  expect(navIdx, "navigation row must be present").toBeGreaterThan(start);
  return html.slice(start, navIdx);
}

beforeEach(() => {
  defaultsOverride.type = "SWISS";
});

describe("TournamentWizard — mode step DOM (type cards, format, stages)", () => {
  for (const type of ALL_TYPES) {
    it(`renders the mode step for ${type}`, async () => {
      const html = await renderWizard(type, "type");
      expect(cardOnly(html)).toMatchSnapshot();
    });
  }
});

describe("TournamentWizard — every step of the classic flow", () => {
  for (const step of ALL_STEPS) {
    it(`renders the ${step} step (SWISS) unchanged`, async () => {
      const html = await renderWizard("SWISS", step);
      expect(cardOnly(html)).toMatchSnapshot();
    });
  }
});

describe("TournamentWizard — full (type x step) render matrix digest", () => {
  it("pins the complete markup of all 35 cells", async () => {
    const rows: string[] = [];
    for (const type of ALL_TYPES) {
      for (const step of ALL_STEPS) {
        const html = await renderWizard(type, step);
        rows.push(
          `${type}/${step} ${html.length} ${createHash("sha256").update(html).digest("hex").slice(0, 32)}`,
        );
      }
    }
    expect(rows.join("\n")).toMatchSnapshot();
  });
});
