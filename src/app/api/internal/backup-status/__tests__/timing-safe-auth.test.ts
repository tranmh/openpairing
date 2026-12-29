import { describe, test, expect, beforeEach, vi } from "vitest";

// BUG-024: authorized() compared the Bearer token to BACKUP_STATUS_SECRET
// with plain `===`, unlike every other secret-token comparison in this
// codebase (invite-token, qr, portal-auth, profile/export all use
// crypto.timingSafeEqual). A naive `===` short-circuits on the first
// mismatched byte, so response timing leaks how many leading characters of
// a guess are correct — a remote attacker who can measure latency can
// recover BACKUP_STATUS_SECRET byte-by-byte.
//
// A timing side channel can't be observed through a unit-level black-box
// (status code) assertion — jsdom/vitest gives no reliable clock for that —
// so this suite pins the WIRING instead: the route must delegate to the
// project's existing timing-safe comparator (verifyInviteToken, the same
// helper invite-token/portal-auth/qr already use) rather than rolling its
// own `===`. Functional correctness (right/wrong secret) is also pinned so
// the fix can't accidentally invert the check while satisfying the spy.

vi.mock("@/lib/db", () => ({
  db: { backupHeartbeat: { upsert: vi.fn(async () => ({})) } },
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => {}) }));

const mockVerify = vi.fn();
vi.mock("@/lib/invite-token", () => ({
  verifyInviteToken: (...args: unknown[]) => mockVerify(...args),
}));

import { POST } from "../route";

function makeRequest(authHeader: string | undefined): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (authHeader !== undefined) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/internal/backup-status", {
    method: "POST",
    headers,
    body: JSON.stringify({ status: "success" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.BACKUP_STATUS_SECRET = "super-secret-token-value";
});

describe("POST /api/internal/backup-status — secret comparison (BUG-024)", () => {
  test("delegates the bearer-vs-secret comparison to the timing-safe helper (not a raw ===)", async () => {
    mockVerify.mockReturnValue(true);
    const res = await POST(makeRequest("Bearer super-secret-token-value") as never);
    expect(res.status).toBe(200);
    expect(mockVerify).toHaveBeenCalledWith(
      "super-secret-token-value",
      "super-secret-token-value",
    );
  });

  test("rejects when the timing-safe helper reports a mismatch", async () => {
    mockVerify.mockReturnValue(false);
    const res = await POST(makeRequest("Bearer wrong-guess") as never);
    expect(res.status).toBe(401);
  });

  test("missing bearer header never reaches the comparator", async () => {
    const res = await POST(makeRequest(undefined) as never);
    expect(res.status).toBe(401);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  test("BACKUP_STATUS_SECRET unset fails closed without calling the comparator", async () => {
    delete process.env.BACKUP_STATUS_SECRET;
    const res = await POST(makeRequest("Bearer anything") as never);
    expect(res.status).toBe(401);
    expect(mockVerify).not.toHaveBeenCalled();
  });
});
