import { describe, test, expect, vi, beforeEach } from "vitest";

// DELETE /api/me/aliases/[id] (unclaim) had ZERO tests before this file.

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    arbiterAlias: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { DELETE } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindUnique = vi.mocked(db.arbiterAlias.findUnique);
const mockUpdate = vi.mocked(db.arbiterAlias.update);

function asUser(id: string) {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id, role: "ARBITER", email: "u@x", name: "U" } as never,
  });
}

function call(id: string) {
  return DELETE(new Request(`http://localhost/api/me/aliases/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DELETE /api/me/aliases/[id]", () => {
  test("401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({
      error: new Response(null, { status: 401 }) as never,
    });
    const res = await call("a1");
    expect(res.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  test("404 when the alias does not exist", async () => {
    asUser("u1");
    mockFindUnique.mockResolvedValue(null as never);
    const res = await call("ghost");
    expect(res.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("403 when the alias belongs to a different user (IDOR)", async () => {
    asUser("u1");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: "someone-else" } as never);
    const res = await call("a1");
    expect(res.status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("403 when the alias is unclaimed (userId null cannot equal the caller)", async () => {
    asUser("u1");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: null } as never);
    const res = await call("a1");
    expect(res.status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("200 happy path clears userId + claimedAt but keeps the row", async () => {
    asUser("u1");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: "u1" } as never);
    mockUpdate.mockResolvedValue({ id: "a1", userId: null } as never);
    const res = await call("a1");
    const body = await (res as Response).json();
    expect((res as Response).status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { userId: null, claimedAt: null },
    });
  });
});
