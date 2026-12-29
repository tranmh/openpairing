/**
 * Helpers for static-markup DOM pins (characterization tests that render a
 * client component with `renderToStaticMarkup` and pin the exact markup).
 *
 * Modelled on src/components/tournament/__tests__/wizard-dom-pin.test.tsx:
 * one sha256 digest row per matrix cell plus a few full snapshots, so a
 * refactor that changes a single byte fails loudly and the snapshot diff
 * stays readable.
 */
import { createHash } from "node:crypto";
import { vi } from "vitest";

/**
 * Replace auto-generated ids with stable sequential tokens.
 *
 * React's `useId()` (`_R_…_` / `«r…»`) and Base UI's derived ids
 * (`base-ui-_R_…_`) encode a component's POSITION in the tree, not anything a
 * user or screen reader observes. Wrapping JSX in a new component — exactly
 * what a component split does — renumbers them although the document is
 * semantically identical. Every occurrence of one id is mapped to the same
 * token in first-appearance order, so label↔control wiring stays pinned.
 */
export function normalizeReactIds(html: string): string {
  const seen = new Map<string, string>();
  return html.replace(/base-ui-_[A-Za-z0-9_]+_|_R_[A-Za-z0-9_]*_|«[A-Za-z0-9]+»/g, (match) => {
    if (!seen.has(match)) seen.set(match, `react-id-${seen.size}`);
    return seen.get(match)!;
  });
}

/** One digest row: `<label> <length> <sha256 prefix>`. */
export function digestRow(label: string, html: string): string {
  return `${label} ${html.length} ${createHash("sha256").update(html).digest("hex").slice(0, 32)}`;
}

/**
 * Make locale/time-zone dependent Date formatting deterministic.
 *
 * Components call `toLocaleDateString([], …)` / `toLocaleString()` without a
 * locale, so the output depends on the machine's ICU default locale and time
 * zone. Calls without an explicit locale are pinned to `en-GB`, and every call
 * without an explicit `timeZone` to UTC. Returns a restore function.
 */
export function pinDateFormatting(locale = "en-GB", timeZone = "UTC"): () => void {
  const methods = ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"] as const;
  const spies = methods.map((name) => {
    const original = Date.prototype[name];
    return vi
      .spyOn(Date.prototype, name)
      .mockImplementation(function (
        this: Date,
        locales?: Intl.LocalesArgument,
        options?: Intl.DateTimeFormatOptions,
      ) {
        const useLocale =
          locales === undefined || (Array.isArray(locales) && locales.length === 0)
            ? locale
            : locales;
        return original.call(this, useLocale, { timeZone, ...options });
      });
  });
  return () => spies.forEach((s) => s.mockRestore());
}
