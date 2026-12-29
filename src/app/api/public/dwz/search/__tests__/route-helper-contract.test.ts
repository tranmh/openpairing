/**
 * GET /api/public/dwz/search — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 apiError.internalServerError through the admin-alerting errorResponse.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
vi.mock("@/lib/rating-lists/dwz-search", () => ({
  searchDwzLocal: vi.fn(() => Promise.reject(new Error("db down"))),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/public/dwz/search error contract", () => {
  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    const res = await GET(new Request("http://localhost/api/public/dwz/search?q=Weber"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/dwz/search", status: 500 },
    });
  });
});
