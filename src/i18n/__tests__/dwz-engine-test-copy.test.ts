// The DWZ engine test report must not read as an official evaluation, and its
// first-rating reason must match the engine (a first rating needs a score
// above zero: ½ / 5 gets one). Checked on the hand-authored bundles.
import { describe, expect, it } from "vitest";
import de from "../../../messages/de.json";
import en from "../../../messages/en.json";

describe("DWZ engine test copy", () => {
  it("the title says experimental", () => {
    expect(en.reports.officialDwz).toMatch(/experimental/i);
    expect(de.reports.officialDwz).toMatch(/experimentell/i);
  });

  it("the banner says the engine is unverified and rated players' results can be far off", () => {
    expect(en.reports.officialDwzBanner).toMatch(/not verified/i);
    expect(en.reports.officialDwzBanner).toMatch(/rated players/i);
    expect(de.reports.officialDwzBanner).toMatch(/nicht .*geprüft/i);
  });

  it("the first-rating reason asks for a score above zero, not \"at least one point\"", () => {
    expect(en.reports.officialDwzReasonUnratedNoFirstRating).not.toMatch(/at least one point/i);
    expect(en.reports.officialDwzReasonUnratedNoFirstRating).toMatch(/above zero/i);
    expect(de.reports.officialDwzReasonUnratedNoFirstRating).not.toMatch(/mindestens einen Punkt/i);
  });

  it("the refusal names super administrators", () => {
    expect((en.reports as Record<string, string>).officialDwzSuperAdminOnly).toMatch(/super admin/i);
  });
});
