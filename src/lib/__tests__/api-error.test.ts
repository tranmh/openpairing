import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => {}),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { errorResponse } from "../api-error";

const mockNotify = vi.mocked(notifyAdmin);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("errorResponse", () => {
  test("returns the JSON body and status the caller asked for", async () => {
    const res = errorResponse(403, "Forbidden", { route: "X" });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body).toEqual({ error: "Forbidden" });
  });

  test.each([500, 502, 503, 599])("notifies for 5xx (%i)", async (status) => {
    errorResponse(status, "x", { route: "POST /a" });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].category).toBe("HTTP_5XX");
  });

  test.each([403, 409, 413])("notifies for monitored 4xx (%i)", async (status) => {
    errorResponse(status, "x", { route: "POST /a" });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].category).toBe("HTTP_4XX");
  });

  test.each([400, 401, 404, 422])("does NOT notify for noisy 4xx (%i)", async (status) => {
    errorResponse(status, "x", { route: "POST /a" });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("includes route, status, userId in alert context", async () => {
    errorResponse(500, "x", {
      route: "POST /api/tournaments",
      userId: "user-123",
      details: { foo: "bar" },
    });
    const arg = mockNotify.mock.calls[0][0];
    expect(arg.context).toMatchObject({
      route: "POST /api/tournaments",
      status: 500,
      userId: "user-123",
      details: { foo: "bar" },
    });
  });

  test("uses category override when caller provides one (5xx)", () => {
    errorResponse(500, "import broke", {
      route: "POST /api/tournaments/trf-import",
      category: "IMPORT_FAILED",
      error: new Error("boom"),
    });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].category).toBe("IMPORT_FAILED");
  });

  test("uses category override on a monitored 4xx", () => {
    errorResponse(403, "nope", {
      route: "POST /api/x",
      category: "IMPORT_FAILED",
    });
    expect(mockNotify.mock.calls[0][0].category).toBe("IMPORT_FAILED");
  });

  test("category override is ignored on non-monitored statuses (no notify)", () => {
    errorResponse(404, "not found", {
      route: "GET /api/x",
      category: "IMPORT_FAILED",
    });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("fingerprintKey override is honored for dedup grouping", () => {
    errorResponse(500, "x", {
      route: "POST /api/x",
      category: "IMPORT_FAILED",
      fingerprintKey: "trf-import|TypeError",
    });
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("trf-import|TypeError");
  });
});

describe("notifyErrorResponse (the alert step alone, for sites that build their own body)", () => {
  test("alerts exactly like errorResponse for the same status and context", async () => {
    const { notifyErrorResponse } = await import("../api-error");
    const err = new Error("pipeline broken");
    notifyErrorResponse(500, { route: "POST /api/tournaments/[id]/rounds", error: err });
    errorResponse(500, "x", { route: "POST /api/tournaments/[id]/rounds", error: err });
    expect(mockNotify).toHaveBeenCalledTimes(2);
    expect(mockNotify.mock.calls[0][0]).toEqual(mockNotify.mock.calls[1][0]);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      category: "HTTP_5XX",
      fingerprintKey: "POST /api/tournaments/[id]/rounds|500|Error",
      context: { route: "POST /api/tournaments/[id]/rounds", status: 500 },
    });
  });

  test.each([400, 401, 404, 422])("does NOT notify for noisy 4xx (%i)", async (status) => {
    const { notifyErrorResponse } = await import("../api-error");
    notifyErrorResponse(status, { route: "POST /a" });
    expect(mockNotify).not.toHaveBeenCalled();
  });
});
