/**
 * admin/clubs/** — approved route-helper change (docs/plans/api-route-helpers-sweep-guide.md):
 * an unexpected failure answers 500 apiError.internalServerError through the
 * admin-alerting errorResponse. The refresh route still marks its JobRun FAILED.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const mockRequireAdmin = vi.fn();
const mockJobCreate = vi.fn();
const mockJobUpdate = vi.fn();
const mockRefreshClubs = vi.fn();
const mockImportCoordinates = vi.fn();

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
vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubs: (...a: unknown[]) => mockRefreshClubs(...a),
}));
vi.mock("@/lib/clubs/import-coordinates", () => ({
  importCoordinates: (...a: unknown[]) => mockImportCoordinates(...a),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as refreshPOST } from "../refresh/route";
import { POST as coordinatesPOST } from "../coordinates/route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireAdmin.mockResolvedValue({ user: { id: "admin1", role: "ADMIN" } });
  mockJobCreate.mockResolvedValue({ id: "job1" });
  mockJobUpdate.mockResolvedValue({});
});

describe("admin clubs error contract", () => {
  test("refresh failure → JobRun FAILED, 500 apiError.internalServerError with an admin alert", async () => {
    mockRefreshClubs.mockRejectedValue(new Error("db down"));
    const res = await refreshPOST(new Request("http://localhost/api/admin/clubs/refresh", { method: "POST" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(mockJobUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job1" },
        data: expect.objectContaining({ status: "FAILED", error: "db down" }),
      }),
    );
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/admin/clubs/refresh", status: 500 },
    });
  });

  test("coordinates import failure → 500 apiError.internalServerError with an admin alert", async () => {
    mockImportCoordinates.mockRejectedValue(new Error("boom"));
    const res = await coordinatesPOST(
      new Request("http://localhost/api/admin/clubs/coordinates", {
        method: "POST",
        headers: { "content-type": "text/csv" },
        body: "club,lat,lng\nA,1,2",
      }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/admin/clubs/coordinates", status: 500 },
    });
  });
});
