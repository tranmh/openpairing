/**
 * admin/system — approved route-helper change (docs/plans/api-route-helpers-sweep-guide.md):
 * an unexpected failure answers 500 common.internalServerError through the
 * admin-alerting errorResponse (was an unhandled throw). The DB probe itself
 * still reports a DB outage in the 200 body.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const mockRequireSuperAdmin = vi.fn();
const mockFindFirst = vi.fn();
const mockQueryRaw = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireSuperAdmin: (...a: unknown[]) => mockRequireSuperAdmin(...a),
}));
vi.mock("@/lib/db", () => ({
  db: {
    jobRun: { findFirst: (...a: unknown[]) => mockFindFirst(...a) },
    $queryRaw: (...a: unknown[]) => mockQueryRaw(...a),
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { GET } from "../route";

const req = () => new Request("http://localhost/api/admin/system");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
  mockQueryRaw.mockResolvedValue([]);
});

describe("admin system error contract", () => {
  test("job lookup failure → 500 common.internalServerError with an admin alert", async () => {
    mockFindFirst.mockRejectedValue(new Error("db down"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/admin/system", status: 500 },
    });
  });

  test("a failing DB probe stays a 200 report without an alert", async () => {
    mockQueryRaw.mockRejectedValue(new Error("no db"));
    mockFindFirst.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { db: { ok: boolean; error: string } };
    expect(body.db).toEqual({ ok: false, error: "no db" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
