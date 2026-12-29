import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Pins the DEFAULT dedup fingerprint `${route}|${status}|${errorClass}` and
 * the extractErrorClass table — previously only the override path was
 * asserted, so any mutation of the default composition (dropped route,
 * swapped separator, wrong error class) survived. The fingerprint is what
 * groups alert emails; a broken default silently floods or over-dedups the
 * admin inbox.
 */

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => {}),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { errorResponse } from "../api-error";

const mockNotify = vi.mocked(notifyAdmin);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("default fingerprint composition", () => {
  test("route|status|ErrorName for an Error instance", () => {
    errorResponse(500, "x", {
      route: "POST /api/tournaments",
      error: new TypeError("boom"),
    });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe(
      "POST /api/tournaments|500|TypeError",
    );
  });

  test("errorClass falls back to 'Error' when the Error has an empty name", () => {
    const err = new Error("x");
    err.name = "";
    errorResponse(503, "x", { route: "GET /api/a", error: err });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("GET /api/a|503|Error");
  });

  test("errorClass is 'none' when no error is passed", () => {
    errorResponse(500, "x", { route: "GET /api/a" });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("GET /api/a|500|none");
  });

  test("errorClass is 'none' for an explicit null error", () => {
    errorResponse(500, "x", { route: "GET /api/a", error: null });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("GET /api/a|500|none");
  });

  test("non-Error throwables fingerprint by typeof", () => {
    errorResponse(500, "x", { route: "GET /api/a", error: "string throw" });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("GET /api/a|500|string");

    vi.clearAllMocks();
    errorResponse(500, "x", { route: "GET /api/a", error: { code: 1 } });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("GET /api/a|500|object");
  });

  test("monitored 4xx uses the same default composition", () => {
    errorResponse(409, "conflict", { route: "PUT /api/b", error: new Error("e") });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("PUT /api/b|409|Error");
  });

  test("the underlying error object is forwarded to notifyAdmin verbatim", () => {
    const err = new RangeError("deep");
    errorResponse(500, "x", { route: "GET /api/a", error: err });
    expect(mockNotify.mock.calls[0][0].error).toBe(err);
  });

  test("response body never leaks fingerprint/context — only { error: message }", async () => {
    const res = errorResponse(500, "public message", {
      route: "GET /api/a",
      userId: "u1",
      details: { secretish: true },
      error: new Error("internal detail"),
    });
    expect(await res.json()).toEqual({ error: "public message" });
  });
});
