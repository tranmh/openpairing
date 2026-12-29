/**
 * admin/percentiles/backfill — approved route-helper changes (docs/plans/api-route-helpers-sweep-guide.md):
 * Zod `details` is the issues array (was the raw ZodError), and a failed
 * backfill still marks its JobRun FAILED and answers 500
 * apiError.internalServerError, now through the admin-alerting errorResponse.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRequireAdmin = vi.fn();
const mockBackfill = vi.fn();
const mockJobCreate = vi.fn();
const mockJobUpdate = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
vi.mock("@/lib/db", () => ({
  db: {
    jobRun: {
      create: (...a: unknown[]) => mockJobCreate(...a),
      update: (...a: unknown[]) => mockJobUpdate(...a),
    },
  },
}));
vi.mock("@/lib/rankings/backfill-percentile-snapshots", () => ({
  backfillPercentileSnapshots: (...a: unknown[]) => mockBackfill(...a),
}));
vi.mock("@/lib/rating-lists/sync-lock", () => ({
  withRatingListSyncLock: (_label: string, _log: unknown, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../route";

const post = (body?: string) =>
  new Request("http://localhost/api/admin/percentiles/backfill", { method: "POST", body });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireAdmin.mockResolvedValue({ user: { id: "admin1", role: "ADMIN" } });
  mockJobCreate.mockResolvedValue({ id: "job1" });
  mockJobUpdate.mockResolvedValue({});
});

describe("admin percentiles backfill error contract", () => {
  it("Zod failure → 400 apiError.validationFailed with the issues array", async () => {
    const res = await POST(post(JSON.stringify({ recompute: "yes" })));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("apiError.validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockJobCreate).not.toHaveBeenCalled();
  });

  it("backfill failure → JobRun FAILED, 500 apiError.internalServerError with an admin alert", async () => {
    mockBackfill.mockRejectedValue(new Error("db down"));
    const res = await POST(post());
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(mockJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job1" },
        data: expect.objectContaining({ status: "FAILED", error: "db down" }),
      }),
    );
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/admin/percentiles/backfill", status: 500 },
    });
  });
});
