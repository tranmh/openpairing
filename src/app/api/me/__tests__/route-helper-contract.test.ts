/**
 * /api/me/* — the error-contract changes of the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md) that newly apply here:
 *   - Zod `details` is the issues array (POST /me/aliases, PATCH /me/profile;
 *     both were flatten())
 *   - uncaught failures → 500 through the admin-alerting errorResponse
 *     (these routes had no catch before).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) => role !== "PLAYER",
}));
vi.mock("@/lib/db", () => ({
  db: {
    arbiterAlias: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as claimAlias } from "../aliases/route";
import { DELETE as unclaimAlias } from "../aliases/[id]/route";
import { PATCH as patchProfile } from "../profile/route";

type Mock = { body: Record<string, unknown>; status: number };
const withBody = (body: unknown) => ({ json: vi.fn(async () => body) }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireAuth).mockResolvedValue({
    session: { user: { id: "u1" } },
    user: { id: "u1", role: "ARBITER", email: "u1@x", name: "U1" },
    authKind: "cookie",
  } as never);
});

describe("me routes: Zod details are the issues array", () => {
  test("POST /me/aliases", async () => {
    const res = (await claimAlias(withBody({}))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.arbiterAlias.update).not.toHaveBeenCalled();
  });

  test("PATCH /me/profile", async () => {
    const res = (await patchProfile(withBody({ publicSlug: "Not A Slug!" }))) as unknown as Mock;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("apiError.validationFailed");
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe("me routes: uncaught failures alert the admin", () => {
  test("DELETE /me/aliases/[id] → 500 apiError.internalServerError + alert", async () => {
    vi.mocked(db.arbiterAlias.findUnique).mockRejectedValue(new Error("db down"));
    const res = (await unclaimAlias(new Request("http://localhost/api/me/aliases/a1"), {
      params: Promise.resolve({ id: "a1" }),
    })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expect(notifyAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ route: "DELETE /api/me/aliases/[id]", status: 500 }),
      }),
    );
  });
});
