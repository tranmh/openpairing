import { describe, test, expect } from "vitest";
import { isServerActionMismatchError } from "@/lib/notify/server-action-mismatch";

describe("isServerActionMismatchError", () => {
  test("matches the Next.js failed-to-find-server-action error", () => {
    const err = new Error(
      "Failed to find Server Action. This request might be from an older or newer deployment. " +
        "Read more: https://nextjs.org/docs/messages/failed-to-find-server-action",
    );
    expect(isServerActionMismatchError(err)).toBe(true);
  });

  test("matches the variant that includes an action id", () => {
    const err = new Error(
      'Failed to find Server Action "7f2a9c". This request might be from an older or newer deployment.',
    );
    expect(isServerActionMismatchError(err)).toBe(true);
  });

  test("matches when nested in a cause chain", () => {
    const err = new Error("failed to handle request", {
      cause: new Error("Failed to find Server Action."),
    });
    expect(isServerActionMismatchError(err)).toBe(true);
  });

  test("does not match unrelated errors", () => {
    expect(isServerActionMismatchError(new Error("boom"))).toBe(false);
    expect(isServerActionMismatchError(new TypeError("x is not a function"))).toBe(false);
    expect(isServerActionMismatchError(null)).toBe(false);
    expect(isServerActionMismatchError(undefined)).toBe(false);
    expect(isServerActionMismatchError("Failed to find Server Action")).toBe(false);
  });

  test("does not match an error whose message merely mentions server actions", () => {
    expect(
      isServerActionMismatchError(new Error("Server Action threw: db connection refused")),
    ).toBe(false);
  });

  test("survives circular cause chains", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    (a as Error & { cause?: unknown }).cause = b;
    expect(isServerActionMismatchError(b)).toBe(false);
  });
});
