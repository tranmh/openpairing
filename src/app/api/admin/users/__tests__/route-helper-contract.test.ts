/**
 * admin/users/** — approved route-helper changes (docs/plans/api-route-helpers-sweep-guide.md):
 * Zod `details` is the issues array (was the raw ZodError), and every 5xx goes
 * through the admin-alerting errorResponse: rethrown unexpected failures (was
 * an unhandled throw) and the impersonate route's serverNotConfigured 500.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const mockRequireAdmin = vi.fn();
const mockFindUnique = vi.fn();
const mockCreate = vi.fn();
const mockMint = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/db", () => {
  const db = {
    user: {
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      create: (...a: unknown[]) => mockCreate(...a),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db };
});
vi.mock("@/lib/audit/admin-log", () => ({ logAdminAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/session-cookie", () => ({
  mintAndSetSessionCookie: (...a: unknown[]) => mockMint(...a),
}));
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn(async () => "hashed") } }));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as createPOST } from "../route";
import { PATCH } from "../[id]/route";
import { POST as impersonatePOST } from "../[id]/impersonate/route";

const ctx = { params: Promise.resolve({ id: "u2" }) };
const jsonReq = (method: string, body: unknown) =>
  new Request("http://localhost/api/admin/users", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireAdmin.mockResolvedValue({
    authKind: "cookie",
    user: { id: "admin1", role: "SUPER_ADMIN", email: "a@x", name: "A" },
  });
  mockFindUnique.mockResolvedValue({ id: "u2", email: "p@x", name: "P", role: "PLAYER" });
});

describe("admin users error contract", () => {
  test("POST Zod failure → 400 apiError.validationFailed with the issues array", async () => {
    const res = await createPOST(jsonReq("POST", { email: "nope", name: "", role: "GOD" }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("apiError.validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("PATCH Zod failure → 400 apiError.validationFailed with the issues array", async () => {
    const res = await PATCH(jsonReq("PATCH", { role: "GOD" }), ctx);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("apiError.validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("POST non-unique create failure → 500 apiError.internalServerError with an admin alert", async () => {
    mockCreate.mockRejectedValue(new Error("db down"));
    const res = await createPOST(jsonReq("POST", { email: "x@example.com", name: "X", role: "ARBITER" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/admin/users", status: 500 },
    });
  });

  test("impersonate cookie-mint failure → 500 apiError.serverNotConfigured with an admin alert", async () => {
    mockMint.mockRejectedValue(new Error("no secret"));
    const res = await impersonatePOST(
      new Request("http://localhost/api/admin/users/u2/impersonate", { method: "POST" }),
      ctx,
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.serverNotConfigured" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/admin/users/[id]/impersonate", status: 500 },
    });
  });
});
