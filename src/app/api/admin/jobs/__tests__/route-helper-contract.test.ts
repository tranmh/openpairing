/**
 * admin/jobs/** — approved route-helper changes (docs/plans/api-route-helpers-sweep-guide.md):
 * Zod `details` is the issues array (fide-sync, was `flatten()`), and an
 * unexpected failure answers 500 internalServerError through the
 * admin-alerting errorResponse (was an unhandled throw).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const mockRequireAdmin = vi.fn();
const mockStartJob = vi.fn();
const mockFindMany = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
vi.mock("@/lib/jobs/runner", () => ({
  startJobInBackground: (...a: unknown[]) => mockStartJob(...a),
}));
vi.mock("@/lib/db", () => ({
  db: { jobRun: { findMany: (...a: unknown[]) => mockFindMany(...a) } },
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as fideSyncPOST } from "../fide-sync/route";
import { POST as dbBackupPOST } from "../db-backup/route";
import { GET as listGET } from "../route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireAdmin.mockResolvedValue({ user: { id: "admin1", role: "ADMIN" } });
  mockStartJob.mockResolvedValue({ id: "job1" });
});

describe("admin jobs error contract", () => {
  test("fide-sync Zod failure → 400 apiError.invalidInput with the issues array, no job", async () => {
    const res = await fideSyncPOST(
      new Request("http://localhost/api/admin/jobs/fide-sync", {
        method: "POST",
        body: JSON.stringify({ type: "bullet-chess" }),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("apiError.invalidInput");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockStartJob).not.toHaveBeenCalled();
  });

  test("db-backup start failure → 500 common.internalServerError with an admin alert", async () => {
    mockStartJob.mockRejectedValue(new Error("db down"));
    const res = await dbBackupPOST(
      new Request("http://localhost/api/admin/jobs/db-backup", { method: "POST" }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/admin/jobs/db-backup", status: 500 },
    });
  });

  test("job list failure → 500 common.internalServerError with an admin alert", async () => {
    mockFindMany.mockRejectedValue(new Error("db down"));
    const res = await listGET(new Request("http://localhost/api/admin/jobs"));
    expect(res.status).toBe(500);
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "GET /api/admin/jobs", status: 500 },
    });
  });
});
