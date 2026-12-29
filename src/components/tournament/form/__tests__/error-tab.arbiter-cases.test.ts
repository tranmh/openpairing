/**
 * Decision record D5/1: a refused submit of the tournament form shows the tab
 * of the first error (`tabOfFirstError`), so the arbiter sees why nothing
 * was saved.
 */
import { describe, expect, it } from "vitest";
import { keepStoredValueErrors, tabOfFirstError } from "../form-context";

describe("tabOfFirstError", () => {
  it.each([
    [{ dateTo: { message: "End date must be on or after start date" } }, "general"],
    [{ name: { message: "x" } }, "general"],
    [{ publicSlug: { message: "x" } }, "general"],
    [{ koBracketFormat: { message: "x" } }, "general"],
    [{ pointsForBye: { message: "x" } }, "other"],
    [{ pointsForRequestedBye: { message: "x" } }, "other"],
    [{ matchPointsForBye: { message: "x" } }, "other"],
    [{ clubProtectionUntilRound: { message: "x" } }, "other"],
    [{ unratedDefaultRating: { message: "x" } }, "other"],
    [{ chess960Sp: { message: "x" } }, "other"],
    [{ fideMode: { message: "x" } }, "other"],
    [{ registrationDeadline: { message: "x" } }, "self-service"],
    [{ descriptionDe: { message: "x" } }, "description"],
    [{}, "general"],
    [{ notAField: { message: "x" } }, "general"],
  ])("%j → %s", (errors, tab) => {
    expect(tabOfFirstError(errors)).toBe(tab);
  });

  it("the first field with an error decides", () => {
    expect(tabOfFirstError({ pointsForBye: { message: "x" }, dateTo: { message: "y" } })).toBe("other");
    expect(tabOfFirstError({ dateTo: { message: "y" }, pointsForBye: { message: "x" } })).toBe("general");
  });

  it("a key whose value is empty is no error", () => {
    expect(tabOfFirstError({ pointsForBye: undefined, registrationDeadline: { message: "x" } })).toBe("self-service");
  });
});

describe("keepStoredValueErrors", () => {
  const err = { message: "x" };

  it("create: every error stays", () => {
    expect(keepStoredValueErrors({ publicSlug: err }, { publicSlug: "open-" }, undefined)).toEqual({ publicSlug: err });
  });

  it("edit: a stored slug / bye left unchanged is no error", () => {
    const initial = { publicSlug: "open-", pointsForBye: 0.3, pointsForRequestedBye: 0.3 };
    expect(
      keepStoredValueErrors({ publicSlug: err, pointsForBye: err, pointsForRequestedBye: err }, initial, initial),
    ).toEqual({});
  });

  it("edit: a changed value meets the rule", () => {
    expect(keepStoredValueErrors({ publicSlug: err }, { publicSlug: "open--" }, { publicSlug: "open-" })).toEqual({
      publicSlug: err,
    });
  });

  it("edit: other fields are never tolerated", () => {
    expect(keepStoredValueErrors({ dateTo: err }, { dateTo: "2026-01-01" }, { dateTo: "2026-01-01" })).toEqual({
      dateTo: err,
    });
  });
});
