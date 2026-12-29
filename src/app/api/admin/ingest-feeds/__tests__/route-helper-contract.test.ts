/**
 * admin/ingest-feeds/** — approved route-helper changes (docs/plans/api-route-helpers-sweep-guide.md):
 * Zod `details` is the issues array (was `flatten()`), and an unexpected
 * failure answers 500 apiError.internalServerError through the admin-alerting
 * errorResponse (was an unhandled throw).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const mockRequireSuperAdmin = vi.fn();
const mockCreate = vi.fn();
const mockFindUnique = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();

vi.mock("@/lib/auth-helpers", () => ({
  requireSuperAdmin: (...a: unknown[]) => mockRequireSuperAdmin(...a),
}));
vi.mock("@/lib/db", () => ({
  db: {
    ingestFeed: {
      create: (...a: unknown[]) => mockCreate(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      update: (...a: unknown[]) => mockUpdate(...a),
      delete: (...a: unknown[]) => mockDelete(...a),
    },
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../route";
import { PATCH, DELETE } from "../[id]/route";

const ctx = { params: Promise.resolve({ id: "f1" }) };
const jsonReq = (method: string, body: string) =>
  new Request("http://localhost/api/admin/ingest-feeds", {
    method,
    headers: { "content-type": "application/json" },
    body,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockRequireSuperAdmin.mockResolvedValue({ user: { id: "su", role: "SUPER_ADMIN" } });
  mockFindUnique.mockResolvedValue({ id: "f1" });
});

describe("admin ingest-feeds error contract", () => {
  test("POST Zod failure → 400 apiError.invalidData with the issues array", async () => {
    const res = await POST(jsonReq("POST", JSON.stringify({ kind: 42 })));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("apiError.invalidData");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("PATCH Zod failure → 400 apiError.invalidData with the issues array", async () => {
    const res = await PATCH(jsonReq("PATCH", JSON.stringify({ label: 42 })), ctx);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown };
    expect(body.error).toBe("apiError.invalidData");
    expect(Array.isArray(body.details)).toBe(true);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("DELETE unexpected failure → 500 apiError.internalServerError with an admin alert", async () => {
    mockDelete.mockRejectedValue(new Error("db down"));
    const res = await DELETE(new Request("http://localhost/api/admin/ingest-feeds/f1"), ctx);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "DELETE /api/admin/ingest-feeds/[id]", status: 500 },
    });
  });
});
