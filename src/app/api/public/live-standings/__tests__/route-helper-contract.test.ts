/**
 * GET /api/public/live-standings — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md). The route had no try/catch
 * (a failure fell through to Next's default 500); it now answers a JSON 500
 * common.internalServerError through the admin-alerting errorResponse. The
 * success response keeps its `Cache-Control: no-store` header.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const loadLiveStandings = vi.fn();
vi.mock("@/lib/landing/loaders", () => ({
  loadLiveStandings: (...a: unknown[]) => loadLiveStandings(...a),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/public/live-standings", () => {
  test("returns the live standings uncached", async () => {
    loadLiveStandings.mockResolvedValue({ tournaments: [] });
    const res = await GET(new Request("http://localhost/api/public/live-standings"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ tournaments: [] });
  });

  test("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    loadLiveStandings.mockRejectedValue(new Error("db down"));
    const res = await GET(new Request("http://localhost/api/public/live-standings"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/live-standings", status: 500 },
    });
  });
});
