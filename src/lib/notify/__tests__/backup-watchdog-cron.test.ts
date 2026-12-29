import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    backupHeartbeat: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("../notify-admin", () => ({
  notifyAdmin: vi.fn(async () => {}),
}));

import { db } from "@/lib/db";
import { notifyAdmin } from "../notify-admin";
import { checkHeartbeat } from "../backup-watchdog-cron";

const mockFind = vi.mocked(db.backupHeartbeat.findUnique);
const mockNotify = vi.mocked(notifyAdmin);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("checkHeartbeat", () => {
  test("alerts BACKUP_MISSING when no heartbeat row exists", async () => {
    mockFind.mockResolvedValue(null);
    await checkHeartbeat();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].category).toBe("BACKUP_MISSING");
    expect(mockNotify.mock.calls[0][0].fingerprintKey).toBe("backup-no-heartbeat-ever");
  });

  test("alerts BACKUP_MISSING when heartbeat is older than 26h", async () => {
    const stale = new Date(Date.now() - 30 * 60 * 60 * 1000); // 30h ago
    mockFind.mockResolvedValue({ lastSuccessAt: stale } as never);
    await checkHeartbeat();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].category).toBe("BACKUP_MISSING");
  });

  test("does NOT alert when heartbeat is fresh (within 26h)", async () => {
    const fresh = new Date(Date.now() - 4 * 60 * 60 * 1000); // 4h ago
    mockFind.mockResolvedValue({ lastSuccessAt: fresh } as never);
    await checkHeartbeat();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("does NOT alert exactly at the boundary (just under 26h)", async () => {
    const justUnder = new Date(Date.now() - (26 * 60 * 60 * 1000 - 60_000));
    mockFind.mockResolvedValue({ lastSuccessAt: justUnder } as never);
    await checkHeartbeat();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("alerts just over 26h boundary", async () => {
    const justOver = new Date(Date.now() - (26 * 60 * 60 * 1000 + 60_000));
    mockFind.mockResolvedValue({ lastSuccessAt: justOver } as never);
    await checkHeartbeat();
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });
});
