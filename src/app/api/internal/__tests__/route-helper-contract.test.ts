/**
 * /api/internal/* — the route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md)
 * routes uncaught failures through the admin-alerting errorResponse (these
 * routes had no catch before). The shared-secret check and the English 4xx
 * bodies are unchanged and pinned by the per-route tests.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/jobs/runner", () => ({
  getBufferedOutput: vi.fn(() => ""),
  startJobInBackground: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    backupHeartbeat: { upsert: vi.fn() },
    jobRun: { findUnique: vi.fn() },
  },
}));

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as backupStatus } from "../backup-status/route";
import { GET as fideImportStatus } from "../fide-import/route";

function expectAlert(route: string) {
  expect(notifyAdmin).toHaveBeenCalledWith(
    expect.objectContaining({ context: expect.objectContaining({ route, status: 500 }) }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  process.env.BACKUP_STATUS_SECRET = "backup-secret";
  process.env.FIDE_IMPORT_SECRET = "fide-secret";
});

describe("internal routes: uncaught failures alert the admin", () => {
  test("POST /internal/backup-status: heartbeat write fails → 500 + alert", async () => {
    vi.mocked(db.backupHeartbeat.upsert).mockRejectedValue(new Error("db down"));
    const res = await backupStatus(
      new NextRequest("http://localhost/api/internal/backup-status", {
        method: "POST",
        headers: { authorization: "Bearer backup-secret", "content-type": "application/json" },
        body: JSON.stringify({ status: "success" }),
      }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
    expectAlert("POST /api/internal/backup-status");
  });

  test("GET /internal/fide-import: job lookup fails → 500 + alert", async () => {
    vi.mocked(db.jobRun.findUnique).mockRejectedValue(new Error("db down"));
    const res = await fideImportStatus(
      new Request("http://localhost/api/internal/fide-import?id=j1", {
        headers: { authorization: "Bearer fide-secret" },
      }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "common.internalServerError" });
    expectAlert("GET /api/internal/fide-import");
  });
});
