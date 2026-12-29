import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The overview page's side of the "Saturday state" (final review, finding 1):
 * it computes the type / stage-system mismatch with the shared helper and
 * opens the convert dialog for `?convert=repair`. ConvertTypeButton's own
 * behaviour is tested in convert-type-button.test.ts.
 *
 * Still a source-text test (allowlisted, src/test/source-text-allowlist.json):
 * the page is a 600-line async server component (database reads of the
 * tournament, stages, rounds, players, session, a dozen child panels), so
 * rendering it to see the two props it hands the button is out of proportion.
 */
const PAGE = readFileSync(
  join(__dirname, "..", "..", "..", "app", "(dashboard)", "tournaments", "[id]", "page.tsx"),
  "utf-8",
);

describe("overview page → ConvertTypeButton (type and stage system disagree)", () => {
  it("computes the mismatch with the shared helper and opens the dialog for ?convert=repair", () => {
    expect(PAGE).toMatch(/implicitStageTypeMismatch\(/);
    expect(PAGE).toMatch(/convert === "repair"/);
    expect(PAGE).toMatch(/pairedAs=\{/);
    expect(PAGE).toMatch(/openRepair=\{/);
  });
});
