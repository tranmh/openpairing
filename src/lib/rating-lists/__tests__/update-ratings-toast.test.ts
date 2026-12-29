import { describe, it, expect } from "vitest";
import {
  buildUpdateRatingsToastDescription,
  matchFieldForRatingListType,
  type UpdateRatingsToastMessages,
} from "../update-ratings-toast";

/**
 * The "0 updated" mystery (prod report: TRF-imported tournament, every
 * `nationalId` NULL, DWZ refresh silently reported "0 of 0"). The route now
 * returns a 6-field breakdown; this helper turns the two *explanatory* counts
 * into the sonner `description` under the headline toast.
 *
 * Pure on purpose — the table component can't be mounted in this suite.
 */

const messages: UpdateRatingsToastMessages = {
  unmatchedNote: (count) => `unmatched:${count}`,
  notFoundNote: (count) => `notfound:${count}`,
  auditNote: () => "audit",
};

function build(
  counts: { unmatched: number; notFoundInList: number; updated: number },
  hasRounds = false,
) {
  return buildUpdateRatingsToastDescription(counts, { hasRounds, messages });
}

describe("buildUpdateRatingsToastDescription", () => {
  it("returns undefined when everything matched and nothing needs explaining", () => {
    expect(build({ unmatched: 0, notFoundInList: 0, updated: 3 })).toBeUndefined();
  });

  it("explains players that carry no ID at all (the reported prod bug)", () => {
    expect(build({ unmatched: 40, notFoundInList: 0, updated: 0 })).toBe(
      "unmatched:40",
    );
  });

  it("explains IDs that are on file but absent from the picked list", () => {
    expect(build({ unmatched: 0, notFoundInList: 2, updated: 0 })).toBe(
      "notfound:2",
    );
  });

  it("stacks both explanations, unmatched first, one per line", () => {
    expect(build({ unmatched: 4, notFoundInList: 2, updated: 1 })).toBe(
      "unmatched:4\nnotfound:2",
    );
  });

  it("appends the frozen-rating audit note only when rounds exist AND something was updated", () => {
    expect(build({ unmatched: 0, notFoundInList: 0, updated: 2 }, true)).toBe(
      "audit",
    );
    expect(build({ unmatched: 4, notFoundInList: 2, updated: 2 }, true)).toBe(
      "unmatched:4\nnotfound:2\naudit",
    );
  });

  it("omits the audit note when rounds exist but nothing was updated", () => {
    expect(build({ unmatched: 4, notFoundInList: 0, updated: 0 }, true)).toBe(
      "unmatched:4",
    );
  });

  it("omits the audit note pre-round-1 even when players were updated", () => {
    expect(build({ unmatched: 1, notFoundInList: 0, updated: 5 }, false)).toBe(
      "unmatched:1",
    );
  });

  it("never emits a note for a zero count", () => {
    const out = build({ unmatched: 0, notFoundInList: 0, updated: 0 }, true);
    expect(out).toBeUndefined();
  });
});

describe("matchFieldForRatingListType — mirrors the server's dispatch", () => {
  it("national lists (NATIONAL, DWZ) match on nationalId", () => {
    expect(matchFieldForRatingListType("NATIONAL")).toBe("nationalId");
    expect(matchFieldForRatingListType("DWZ")).toBe("nationalId");
  });

  it("every FIDE flavour matches on fideId", () => {
    expect(matchFieldForRatingListType("FIDE_STANDARD")).toBe("fideId");
    expect(matchFieldForRatingListType("FIDE_RAPID")).toBe("fideId");
    expect(matchFieldForRatingListType("FIDE_BLITZ")).toBe("fideId");
  });

  it("an unknown/undefined type falls back to fideId, like the server's `type !== NATIONAL && type !== DWZ`", () => {
    expect(matchFieldForRatingListType(undefined)).toBe("fideId");
    expect(matchFieldForRatingListType("SOMETHING_NEW")).toBe("fideId");
  });
});
