"use client";

import { useTranslations } from "next-intl";

/**
 * How long after Create mounts — or after a click it let through — a click
 * the browser counts as the second or third of a sequence is taken as a
 * repeat. The browser counts clicks within the OS double-click interval,
 * which defaults to 500 ms on Windows and macOS (400 ms on GNOME), so the
 * second click of a double-click on Next lands on the fresh Create well
 * inside it, while a deliberate click after Review has been on screen that
 * long is no repeat, whatever its count.
 */
export const REPEAT_CLICK_MS = 500;

/**
 * Whether a click on Create repeats one it must not act on twice: counted as
 * click 2+ (`detail` > 1) and within REPEAT_CLICK_MS of `since` (Create's
 * mount or the last click it let through; unknown counts as just now).
 * Keyboard and assistive-technology activation (detail 0) and a single click
 * (detail 1) never repeat.
 */
export function isRepeatClick(detail: number, now: number, since: number | undefined): boolean {
  if (detail <= 1) return false;
  return since === undefined || now - since < REPEAT_CLICK_MS;
}

// Per mounted Create node: when it mounted, then when it last let a click
// through. Keyed by the node, so each Create mount (keyed below) starts fresh.
const createSince = new WeakMap<Element, number>();

/** Back / Next / Create row under the wizard's step card. */
export function WizardNavigation({
  stepIndex,
  isLast,
  loading,
  goBack,
  goNext,
  saveDraft,
  now = () => performance.now(),
}: {
  stepIndex: number;
  isLast: boolean;
  loading: boolean;
  goBack: () => void;
  goNext: () => void;
  /** Create it now, not public, and go on later. */
  saveDraft: () => void;
  /** The clock of the repeat-click guard (injected by the unit tests). */
  now?: () => number;
}) {
  const tw = useTranslations("wizard");

  return (
    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18, gap: 12 }}>
      <button
        type="button"
        className="bg-btn ghost"
        style={{ alignSelf: "flex-start" }}
        onClick={goBack}
        disabled={stepIndex === 0 || loading}
      >
        {tw("back")}
      </button>
      {/*
        Next and Create are two elements with their own keys, never one
        <button> whose type flips. Unkeyed, React reused the clicked Next node
        and turned it into type="submit" when goNext() moved to Review — that
        commit lands before the click's activation behaviour runs, so leaving
        the last-but-one step submitted the form (follow-up 13b). The keys make
        React mount a fresh Create node instead; preventDefault() keeps Next
        from submitting even if the two are ever merged again.

        A fresh node does not stop a double-click, though: its first click
        mounts Create where Next was, and the second click of the pair lands
        on Create and submitted before the arbiter had seen Review. `detail`
        is the browser's click count, so Create cancels a click above 1 that
        lands within REPEAT_CLICK_MS of its mount (the callback ref records
        it) or of the last click it let through (the second click of a
        double-click on Create posts once). A deliberate click after Review
        has been on screen a moment submits even when the browser counts it
        as click 2 or 3 (a fast Next → Create, a retry); a single click (1)
        and keyboard activation (Enter/Space dispatch a click with detail 0)
        always submit.
      */}
      <span style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "flex-end" }}>
      <button type="button" className="bg-btn ghost" onClick={saveDraft} disabled={loading} data-testid="wizard-save-draft">
        {tw("saveDraft")}
      </button>
      {isLast ? (
        <button
          key="create"
          type="submit"
          className="bg-btn acc"
          ref={(node) => {
            if (node && !createSince.has(node)) createSince.set(node, now());
          }}
          onClick={(event) => {
            const at = now();
            if (isRepeatClick(event.detail, at, createSince.get(event.currentTarget))) {
              event.preventDefault();
              return;
            }
            createSince.set(event.currentTarget, at);
          }}
          disabled={loading}
        >
          {loading ? tw("creating") : tw("create")}
        </button>
      ) : (
        <button
          key="next"
          type="button"
          className="bg-btn acc"
          onClick={(event) => {
            event.preventDefault();
            goNext();
          }}
          disabled={loading}
        >
          {tw("next")}
        </button>
      )}
      </span>
    </div>
  );
}
