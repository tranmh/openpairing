import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Static-analysis guard for the "stale data on dialog reopen" bug.
 *
 * The PlayerForm dialog is mounted once and its open/close state is driven by
 * the `open` prop. The form is initialised with `useForm({ defaultValues })`,
 * but those defaults only apply on mount — they are NOT re-applied when the
 * parent flips `open` back to true. Without an explicit reset on reopen,
 * fields like `birthDate` retain whatever value was last typed.
 *
 * Repro: arbiter creates an unknown player with a birthdate, dialog closes,
 * arbiter clicks "Add player" again → previous birthdate is still pre-filled.
 *
 * The fix is to gate the form-reset useEffect on `open` (in addition to
 * `editingPlayer`), so reopening the dialog re-runs the effect and resets
 * the form to its defaults.
 */

const source = readFileSync(
  join(__dirname, "..", "player-form.tsx"),
  "utf-8",
);

describe("player-form.tsx form-reset on dialog open", () => {
  it("includes `open` in the dependency array of the form-reset useEffect", () => {
    // Find the useEffect that calls `reset(playerDefaults)` and inspect its
    // dependency array. It must list `open` so that re-opening the dialog
    // (open: false → true) re-runs the effect and clears stale fields.
    const match = source.match(
      /reset\(playerDefaults\);[\s\S]*?\}\s*,\s*\[([^\]]+)\]\s*\)\s*;/,
    );
    expect(match, "Could not locate the form-reset useEffect").not.toBeNull();
    const deps = match![1];
    expect(deps, `dep array was: ${deps}`).toMatch(/\bopen\b/);
    expect(deps, `dep array was: ${deps}`).toMatch(/\beditingPlayer\b/);
  });

  it("does not run the reset body when the dialog is closed", () => {
    // Guard against a regression where the effect runs on every open-toggle
    // (including close) and unnecessarily writes to form state. The effect
    // body should early-return when `open` is false.
    //
    // We accept any of: `if (!open) return`, `if (!open) { return; }`,
    // or wrapping the whole body in `if (open) { ... }`.
    const earlyReturn = /if\s*\(\s*!\s*open\s*\)\s*\{?\s*return/;
    const wrapped = /if\s*\(\s*open\s*\)\s*\{[\s\S]*?reset\(playerDefaults\)/;
    expect(earlyReturn.test(source) || wrapped.test(source)).toBe(true);
  });
});
