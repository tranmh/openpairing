/**
 * The visibility control of a test copy (docs/plans/arbiter-flexibility.md,
 * Phase 6) is disabled on DRAFT with the block's reason — the same condition
 * under which the settings PUT answers TEST_COPY_NOT_PUBLIC. Rendered with
 * react-dom/server (no jsdom in this project), like general-knockout-lock.
 */
import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { GeneralTimeControlSection } from "../general-time-control-section";
import type { TournamentFormSectionProps } from "../form-context";

function props(values: Partial<TournamentFormValues>): TournamentFormSectionProps {
  return {
    register: vi.fn((name: string) => ({ name, onChange: vi.fn(), onBlur: vi.fn(), ref: vi.fn() })) as never,
    setValue: vi.fn() as never,
    errors: {},
    values: { timeControlType: "STANDARD", ...values } as TournamentFormValues,
    mode: "edit",
    readOnly: false,
    tournamentType: "SWISS",
    isTeam: false,
    isWam: false,
    isKnockout: false,
    rrAuto: false,
  };
}

const render = (locked: boolean, values: Partial<TournamentFormValues> = { visibility: "DRAFT" }) =>
  renderToStaticMarkup(<GeneralTimeControlSection {...props(values)} visibilityLocked={locked} />);

const DISABLED = /\s(disabled(=""|\s|>)|data-disabled|aria-disabled="true")/;
const triggers = (html: string) => html.match(/<button[^>]*>/g) ?? [];

describe("GeneralTimeControlSection — visibility of a test copy", () => {
  test("locked: the visibility trigger is disabled and points at the reason", () => {
    const html = render(true);
    const visibility = triggers(html).find((t) => t.includes('aria-describedby="visibility-test-copy"'));
    expect(visibility).toBeDefined();
    expect(visibility).toMatch(DISABLED);
    expect(html).toContain('id="visibility-test-copy"');
    expect(html).toContain("reason.TEST_COPY_NOT_PUBLIC");
    expect(html).toMatch(/role="note"/);
  });

  test("unlocked: nothing disabled, no reason", () => {
    const html = render(false, { visibility: "PUBLISHED" });
    expect(triggers(html).some((t) => DISABLED.test(t))).toBe(false);
    expect(html).not.toContain("TEST_COPY_NOT_PUBLIC");
  });
});
