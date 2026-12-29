import { describe, test, expect, afterEach, beforeEach, vi } from "vitest";
import { readdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Same rationale as backup-status/__tests__/timing-safe-auth.test.ts
// (BUG-024): a plain `===` between the Bearer token and the shared secret
// short-circuits on the first mismatched byte, so response timing leaks how
// many leading characters of a guess are correct and a remote attacker who
// can measure latency recovers FIDE_IMPORT_SECRET byte-by-byte.
//
// A timing side channel can't be observed through a unit-level black-box
// (status code) assertion, so this suite pins the WIRING instead: the route
// must delegate to the project's existing timing-safe comparator
// (verifyInviteToken, via verifyInternalBearer) rather than rolling its own
// `===`. Functional correctness (right/wrong secret) is pinned too so the
// fix can't invert the check while satisfying the spy.

vi.mock("@/lib/jobs/runner", () => ({
  startJobInBackground: vi.fn(async () => ({ id: "job-1" })),
  getBufferedOutput: vi.fn(() => ""),
}));
vi.mock("@/lib/db", () => ({
  db: { jobRun: { findUnique: vi.fn(async () => null) } },
}));
vi.mock("@/lib/rating-lists/fide-sync", () => ({
  syncFideRatingList: vi.fn(async () => ({
    playerCount: 0,
    validityPeriod: null,
    skipped: true,
  })),
}));

const mockVerify = vi.fn();
vi.mock("@/lib/invite-token", () => ({
  verifyInviteToken: (...args: unknown[]) => mockVerify(...args),
}));

import { GET, POST } from "../route";

const SECRET = "super-secret-token-value";

function makeRequest(method: "GET" | "POST", authHeader: string | undefined): Request {
  const headers = new Headers();
  if (authHeader !== undefined) headers.set("authorization", authHeader);
  const url =
    method === "POST"
      ? "http://localhost/api/internal/fide-import?type=FIDE_BLITZ"
      : "http://localhost/api/internal/fide-import?id=job-1";
  return new Request(url, {
    method,
    headers,
    ...(method === "POST" ? { body: new Uint8Array([0x50, 0x4b, 3, 4]) } : {}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.FIDE_IMPORT_SECRET = SECRET;
});

// The authorized POSTs spool their body to tmpdir; the job runner is mocked
// so nothing else consumes those files.
afterEach(async () => {
  for (const name of await readdir(tmpdir())) {
    if (name.startsWith("fide-upload-")) {
      await unlink(join(tmpdir(), name)).catch(() => {});
    }
  }
});

describe("/api/internal/fide-import — secret comparison (BUG-024 convention)", () => {
  test("POST delegates the bearer-vs-secret comparison to the timing-safe helper", async () => {
    mockVerify.mockReturnValue(true);
    const res = await POST(makeRequest("POST", `Bearer ${SECRET}`));
    expect(res.status).toBe(202);
    expect(mockVerify).toHaveBeenCalledWith(SECRET, SECRET);
  });

  test("GET delegates the bearer-vs-secret comparison to the timing-safe helper", async () => {
    mockVerify.mockReturnValue(true);
    const res = await GET(makeRequest("GET", `Bearer ${SECRET}`));
    // 404 (job id not found by the mocked db) proves auth passed.
    expect(res.status).toBe(404);
    expect(mockVerify).toHaveBeenCalledWith(SECRET, SECRET);
  });

  test("rejects when the timing-safe helper reports a mismatch", async () => {
    mockVerify.mockReturnValue(false);
    const res = await POST(makeRequest("POST", "Bearer wrong-guess"));
    expect(res.status).toBe(401);
  });

  test("missing bearer header never reaches the comparator", async () => {
    const res = await POST(makeRequest("POST", undefined));
    expect(res.status).toBe(401);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  test("an empty bearer token never reaches the comparator", async () => {
    const res = await POST(makeRequest("POST", "Bearer "));
    expect(res.status).toBe(401);
    expect(mockVerify).not.toHaveBeenCalled();
  });

  test("FIDE_IMPORT_SECRET unset fails closed without calling the comparator", async () => {
    delete process.env.FIDE_IMPORT_SECRET;
    const res = await POST(makeRequest("POST", "Bearer anything"));
    expect(res.status).toBe(401);
    expect(mockVerify).not.toHaveBeenCalled();
  });
});
