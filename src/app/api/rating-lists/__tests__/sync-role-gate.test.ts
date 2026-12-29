import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const { requireAuthMock, requireAdminMock } = vi.hoisted(() => ({
  requireAuthMock: vi.fn(),
  requireAdminMock: vi.fn(),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: requireAuthMock,
  requireAdmin: requireAdminMock,
}));
vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) =>
    Response.json({ error: message }, { status }),
}));
vi.mock("@/lib/rating-lists/fide-sync", () => ({
  syncFideRatingList: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/rating-lists/dwz-sync", () => ({
  syncDwzRatingList: vi.fn().mockResolvedValue({ ok: true }),
}));

import { POST as fideSyncPOST } from "../fide-sync/route";
import { POST as dwzSyncPOST } from "../dwz-sync/route";

function asUser(role: string) {
  const result = {
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "U" } as never,
  };
  requireAuthMock.mockResolvedValue(result);
  // Mirror requireAdmin's real semantics: admin tier passes, others 403.
  requireAdminMock.mockResolvedValue(
    role === "ADMIN" || role === "SUPER_ADMIN"
      ? result
      : { error: Response.json({ error: "forbidden" }, { status: 403 }) },
  );
}

function fideReq() {
  return new Request("http://localhost/api/rating-lists/fide-sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "FIDE_STANDARD" }),
  });
}

function dwzReq() {
  return new Request("http://localhost/api/rating-lists/dwz-sync", { method: "POST" });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("rating-list sync routes — admin-tier gate", () => {
  test("SUPER_ADMIN can trigger FIDE sync (superset of ADMIN)", async () => {
    asUser("SUPER_ADMIN");
    const res = await fideSyncPOST(fideReq());
    expect(res.status).toBe(200);
  });

  test("SUPER_ADMIN can trigger DWZ sync", async () => {
    asUser("SUPER_ADMIN");
    const res = await dwzSyncPOST(dwzReq());
    expect(res.status).toBe(200);
  });

  test("ADMIN can trigger FIDE sync", async () => {
    asUser("ADMIN");
    const res = await fideSyncPOST(fideReq());
    expect(res.status).toBe(200);
  });

  test("ARBITER cannot trigger FIDE sync", async () => {
    asUser("ARBITER");
    const res = await fideSyncPOST(fideReq());
    expect(res.status).toBe(403);
  });

  test("ARBITER cannot trigger DWZ sync", async () => {
    asUser("ARBITER");
    const res = await dwzSyncPOST(dwzReq());
    expect(res.status).toBe(403);
  });
});

describe("FIDE sync — error contract", () => {
  test("invalid type → 400 invalidInput, details is the issues array", async () => {
    asUser("ADMIN");
    const res = await fideSyncPOST(
      new Request("http://localhost/api/rating-lists/fide-sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "BOGUS" }),
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalidInput");
    expect(Array.isArray(body.details)).toBe(true);
  });
});
