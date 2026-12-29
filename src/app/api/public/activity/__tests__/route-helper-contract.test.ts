/**
 * GET /api/public/activity — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure is a
 * 500 apiError.internalServerError that goes through the admin-alerting
 * errorResponse.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
const tournamentFindMany = vi.fn();
const roundFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findMany: (...a: unknown[]) => tournamentFindMany(...a) },
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  tournamentFindMany.mockResolvedValue([]);
  roundFindMany.mockResolvedValue([]);
});

describe("GET /api/public/activity error contract", () => {
  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    roundFindMany.mockRejectedValue(new Error("db down"));
    const res = await GET(new Request("http://localhost/api/public/activity"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/public/activity", status: 500 },
    });
  });
});
