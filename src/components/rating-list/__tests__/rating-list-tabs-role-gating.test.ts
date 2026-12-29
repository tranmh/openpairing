import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Source-level guard: the import tabs on the rating-list page must be
 * hidden for PLAYER and VIEWER (and any other non-manage role). The
 * `userRole` prop is plumbed in for exactly this purpose; before this fix
 * it was forwarded only to the table, never consulted for the import
 * controls.
 */
const SRC = readFileSync(
  resolve(__dirname, "../rating-list-tabs.tsx"),
  "utf-8",
);

describe("RatingListTabs role gating (source guard)", () => {
  it("consumes userRole for an import-vs-readonly branch", () => {
    // Either branch a literal `canManage` flag on userRole, or directly
    // check the role string. Either is acceptable; we just verify the prop
    // is no longer ignored.
    expect(SRC).toMatch(/canManage\s*=|canImport\s*=|userRole\s*===/);
  });

  it("only renders the FIDE/National import controls when the role can manage", () => {
    // Look for a guard around the import-tabs surface. The implementation
    // wraps the entire import-tabs block in `{canManage && (...)}`. Allow
    // either the canManage variable or a direct role check, paired with
    // any of the import controls (chip tabs, <Tabs>, FideImport, NationalImport).
    expect(SRC).toMatch(
      /\{(canManage|canImport)[\s\S]*(<Tabs|bg-chip|FideImport|NationalImport)/,
    );
  });

  it("keeps RatingListTable visible to every role (read-only is fine for all)", () => {
    expect(SRC).toContain("RatingListTable");
  });
});
