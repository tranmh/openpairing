/** Rating lists need an arbiter account (docs/plans/offline-arbiter-activity.md): the binary refuses before any request. */
import { describe, expect, it } from "vitest";
import { arbiterAccountRefusal, RatingListImportError } from "../binary-rating-lists";

describe("arbiterAccountRefusal", () => {
  it.each(["PLAYER", "VIEWER", "", "SOMETHING_ELSE"])("refuses a stored %j account with ARBITER_ACCOUNT_REQUIRED", (role) => {
    const err = arbiterAccountRefusal({ role });
    expect(err).toBeInstanceOf(RatingListImportError);
    expect(err?.code).toBe("ARBITER_ACCOUNT_REQUIRED");
  });
  it.each(["ARBITER", "ADMIN", "SUPER_ADMIN"])("lets %s through", (role) => {
    expect(arbiterAccountRefusal({ role })).toBeNull();
  });
  it("no connection: nothing to refuse here (the route answers NOT_CONNECTED)", () => {
    expect(arbiterAccountRefusal(null)).toBeNull();
    expect(arbiterAccountRefusal(undefined)).toBeNull();
  });
});
