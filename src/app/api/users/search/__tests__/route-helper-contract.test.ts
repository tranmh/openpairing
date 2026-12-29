/**
 * users/search — approved route-helper change (docs/plans/api-route-helpers-sweep-guide.md):
 * an unexpected failure answers 500 apiError.internalServerError through the
 * admin-alerting errorResponse.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const mockRequireAuth = vi.fn();
const mockFindMany = vi.fn();
const mockCount = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: (...a: unknown[]) => mockRequireAuth(...a),
  canManageTournaments: (role: string) => ["ARBITER", "ADMIN", "SUPER_ADMIN"].includes(role),
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      count: (...a: unknown[]) => mockCount(...a),
    },
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireAuth.mockResolvedValue({ user: { id: "u1", role: "ARBITER" } });
});

describe("users search error contract", () => {
  test("an unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    mockFindMany.mockRejectedValue(new Error("db down"));
    mockCount.mockResolvedValue(0);
    const res = await GET(new Request("http://localhost/api/users/search?q=Test"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/users/search", status: 500 },
    });
  });
});
