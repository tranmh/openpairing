import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { REPEAT_CLICK_MS, WizardNavigation } from "../wizard-navigation";

/**
 * The wizard's Back / Next / Create row (follow-up 13b in
 * docs/plans/maintainability-refactoring.md).
 *
 * The bug: "Next" on the step before Review created the tournament. "Next" and
 * "Create tournament" were the same reconciled element, so React reused one DOM
 * <button> and flipped its `type` to "submit" when the step index reached
 * Review. The async goNext() commits that flip inside the click's microtask
 * checkpoint, before the button's activation behaviour runs, so the click that
 * left the last-but-one step submitted the form.
 *
 * There is no DOM test environment here (see convert-type-button.test.ts), so
 * the click itself is pinned by e2e/tests/ui/refactor-parity/tournament-wizard.spec.ts.
 * This file pins the two structural guarantees of the fix on the element tree:
 * Next and Create are distinct elements (different keys, so React mounts a new
 * node instead of mutating the clicked one) and Next cancels the click's
 * default action itself — plus Create's repeat-click guard, driven through its
 * callback ref and click handler with an injected clock.
 */

vi.mock("next-intl", () => ({
  useTranslations: (namespace?: string) => {
    const t = (key: string) => (namespace ? `${namespace}.${key}` : key);
    t.has = () => true;
    return t;
  },
}));

type ButtonElement = React.ReactElement<{
  type?: string;
  onClick?: (event: unknown) => void;
  ref?: unknown;
  disabled?: boolean;
  children?: React.ReactNode;
}>;

function render(props: Partial<React.ComponentProps<typeof WizardNavigation>> = {}) {
  const goBack = vi.fn();
  const goNext = vi.fn();
  // Called as a plain function: the only hook it uses is the mocked
  // useTranslations, so this yields the element tree React would reconcile.
  const tree = WizardNavigation({
    stepIndex: 3,
    isLast: false,
    loading: false,
    goBack,
    goNext,
    saveDraft: vi.fn(),
    ...props,
  }) as React.ReactElement<{ children: React.ReactNode }>;
  const [back, right] = tree.props.children as ButtonElement[];
  const [, primary] = (right.props as { children: ButtonElement[] }).children;
  return { tree, back, primary, goBack, goNext };
}

describe("WizardNavigation", () => {
  it("renders Next and Create as distinct elements, so React never mutates the clicked button into a submit", () => {
    const next = render({ isLast: false }).primary;
    const create = render({ isLast: true }).primary;
    expect(next.props.type).toBe("button");
    expect(create.props.type).toBe("submit");
    // Same element type at the same position with equal keys is one DOM node.
    expect(next.key).not.toBe(create.key);
  });

  it("Next cancels the click's default action and advances", () => {
    const { primary, goNext } = render({ isLast: false });
    const event = { preventDefault: vi.fn() };
    primary.props.onClick?.(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(goNext).toHaveBeenCalledTimes(1);
  });

  it.each([0, 1, 2, 3])("Next is type=button on every step before Review (step %i)", (stepIndex) => {
    const html = renderToStaticMarkup(
      <WizardNavigation stepIndex={stepIndex} isLast={false} loading={false} goBack={() => {}} goNext={() => {}} saveDraft={() => {}} />,
    );
    expect(html).not.toContain('type="submit"');
    expect(html).toContain('type="button" class="bg-btn acc"');
    expect(html).toContain("wizard.next");
  });

  it("Create is the only submit button and appears only on Review", () => {
    const html = renderToStaticMarkup(
      <WizardNavigation stepIndex={4} isLast loading={false} goBack={() => {}} goNext={() => {}} saveDraft={() => {}} />,
    );
    expect(html.match(/type="submit"/g)).toHaveLength(1);
    expect(html).toContain("wizard.create");
    expect(html).not.toContain("wizard.next");
  });

  /*
   * Double-click on Next at the step before Review: the first click swaps Next
   * for the freshly mounted Create at the same position, the second click of
   * the pair lands on Create and submitted the form, skipping Review. The
   * second click of a double-click carries `detail` 2 (the click count), so
   * Create cancels a click above 1 that lands within REPEAT_CLICK_MS of its
   * mount — and, for a double-click on Create itself, of the click it let
   * through. A single click (detail 1) and keyboard activation (Enter/Space
   * dispatch a click with detail 0) always submit.
   *
   * R3 (second review of 13b): cancelling every click with `detail` > 1 also
   * swallowed a deliberate click on Create that the browser counted as click
   * 2 or 3 (a fast Next → Create, a retry), with no feedback; once Create has
   * been on screen longer than the interval, such a click submits.
   *
   * The browser behaviour is pinned in
   * e2e/tests/ui/refactor-parity/tournament-wizard.spec.ts.
   */
  describe("Create's repeat-click guard (injected clock)", () => {
    function mountCreate() {
      let clock = 10_000;
      const { primary } = render({ isLast: true, now: () => clock });
      const node = {} as HTMLButtonElement;
      // React attaches the mounted node through the callback ref.
      (primary.props.ref as ((el: HTMLButtonElement | null) => void) | undefined)?.(node);
      const click = (detail: number) => {
        const event = { detail, currentTarget: node, preventDefault: vi.fn() };
        primary.props.onClick?.(event);
        return event.preventDefault.mock.calls.length > 0;
      };
      return { advance: (ms: number) => (clock += ms), click };
    }

    it.each([2, 3])("cancels click %i landing just after Create mounted (double-click on Next)", (detail) => {
      const { advance, click } = mountCreate();
      advance(100);
      expect(click(detail)).toBe(true);
    });

    it.each([
      [1, "a single pointer click"],
      [0, "keyboard activation"],
    ])("lets detail %i (%s) submit, even just after Create mounted", (detail) => {
      const { click } = mountCreate();
      expect(click(detail)).toBe(false);
    });

    it("a double-click on Create submits on its first click only", () => {
      const { advance, click } = mountCreate();
      advance(2_000);
      expect(click(1)).toBe(false);
      advance(80);
      expect(click(2)).toBe(true);
    });

    it.each([2, 3])("a click counted as click %i, once Create has been mounted a moment, submits", (detail) => {
      const { advance, click } = mountCreate();
      advance(REPEAT_CLICK_MS + 300);
      expect(click(detail)).toBe(false);
    });

    it("a rapid retry after a swallowed repeat submits once the interval has passed", () => {
      const { advance, click } = mountCreate();
      advance(100);
      expect(click(2)).toBe(true);
      advance(REPEAT_CLICK_MS);
      expect(click(3)).toBe(false);
    });
  });

  it("Back never submits", () => {
    const { back, goBack } = render({ isLast: true });
    expect(back.props.type).toBe("button");
    back.props.onClick?.({ preventDefault: vi.fn() });
    expect(goBack).toHaveBeenCalledTimes(1);
  });
});
