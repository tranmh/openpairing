import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    backupHeartbeat: {
      upsert: vi.fn(async () => ({})),
    },
  },
}));

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => {}),
}));

import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../route";

const mockUpsert = vi.mocked(db.backupHeartbeat.upsert);
const mockNotify = vi.mocked(notifyAdmin);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.BACKUP_STATUS_SECRET = "test-secret";
});

function makeRequest(opts: {
  body?: unknown;
  authHeader?: string | null;
}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.authHeader !== null && opts.authHeader !== undefined) {
    headers.set("authorization", opts.authHeader);
  } else if (opts.authHeader !== null) {
    headers.set("authorization", "Bearer test-secret");
  }
  return new Request("http://localhost/api/internal/backup-status", {
    method: "POST",
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

describe("POST /api/internal/backup-status", () => {
  test("rejects requests without an auth header", async () => {
    const res = await POST(makeRequest({
      body: { status: "success" },
      authHeader: null,
    }) as never);
    expect(res.status).toBe(401);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("rejects requests with a wrong bearer token", async () => {
    const res = await POST(makeRequest({
      body: { status: "success" },
      authHeader: "Bearer wrong-secret",
    }) as never);
    expect(res.status).toBe(401);
  });

  test("rejects when BACKUP_STATUS_SECRET is unset (fail-closed)", async () => {
    delete process.env.BACKUP_STATUS_SECRET;
    const res = await POST(makeRequest({
      body: { status: "success" },
      authHeader: "Bearer anything",
    }) as never);
    expect(res.status).toBe(401);
  });

  test("rejects malformed bodies with 400", async () => {
    const res = await POST(makeRequest({
      body: { status: "weird" },
      authHeader: "Bearer test-secret",
    }) as never);
    expect(res.status).toBe(400);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  test("success path upserts heartbeat", async () => {
    const res = await POST(makeRequest({
      body: { status: "success", filename: "f.sql.gz", sizeBytes: 1234 },
      authHeader: "Bearer test-secret",
    }) as never);
    expect(res.status).toBe(200);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
    expect(mockNotify).not.toHaveBeenCalled();
    const call = mockUpsert.mock.calls[0][0];
    expect(call.create.lastFilename).toBe("f.sql.gz");
    expect(call.update.lastSizeBytes).toBe(1234);
  });

  test("failure path fires BACKUP_FAILED notification", async () => {
    const res = await POST(makeRequest({
      body: {
        status: "failure",
        filename: "f.sql.gz",
        error: "pg_dump: connection refused",
      },
      authHeader: "Bearer test-secret",
    }) as never);
    expect(res.status).toBe(200);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].category).toBe("BACKUP_FAILED");
  });
});
