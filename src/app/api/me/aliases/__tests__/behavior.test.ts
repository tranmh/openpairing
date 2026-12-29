import { describe, test, expect, vi, beforeEach } from "vitest";

// GET /api/me/aliases (the list) and the claim-resolution business logic
// of POST (aliasId vs rawName lookup, aliasNotFound, aliasAlreadyClaimed,
// idempotent re-claim) had no coverage beyond the manage-tier role gate in
// role-gate.test.ts.

vi.mock("next-intl/server", async () => (await import("@/test/mocks/intl")).intlKeyOnly());
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/arbiter/normalize", () => ({
  normalizeArbiterName: vi.fn((raw: string) => (raw.trim() ? raw.trim().toLowerCase() : null)),
  legacyArbiterKey: vi.fn((raw: string) => `legacy:${raw.trim().toLowerCase()}`),
}));
vi.mock("@/lib/db", () => ({
  db: {
    arbiterAlias: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { GET, POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindMany = vi.mocked(db.arbiterAlias.findMany);
const mockFindUnique = vi.mocked(db.arbiterAlias.findUnique);
const mockUpdate = vi.mocked(db.arbiterAlias.update);
const mockFindFirst = vi.mocked(db.arbiterAlias.findFirst);

function asUser(role = "ARBITER", id = "u1") {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id, role, email: "u@x", name: "U" } as never,
  });
}

function postReq(body: unknown) {
  return new Request("http://localhost/api/me/aliases", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/me/aliases", () => {
  test("401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ error: new Response(null, { status: 401 }) as never });
    const res = await GET(new Request("http://localhost/api/me/aliases"));
    expect(res.status).toBe(401);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("200 scopes the list to the caller's own claimed aliases, ordered by name", async () => {
    asUser();
    mockFindMany.mockResolvedValue([
      { id: "a1", normalizedName: "arbiter one", rawNames: ["Arbiter One"], claimedAt: new Date() },
    ] as never);
    const res = await GET(new Request("http://localhost/api/me/aliases"));
    expect(res.status).toBe(200);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "u1" },
        orderBy: { normalizedName: "asc" },
      }),
    );
  });
});

describe("POST /api/me/aliases — claim resolution", () => {
  test("404 aliasNotFound when aliasId does not resolve", async () => {
    asUser();
    mockFindUnique.mockResolvedValue(null as never);
    const res = await POST(postReq({ aliasId: "ghost" }));
    expect(res.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("404 aliasNotFound when rawName normalizes to nothing (blank/whitespace)", async () => {
    asUser();
    const res = await POST(postReq({ rawName: "   " }));
    expect(res.status).toBe(404);
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("resolves by rawName via normalizeArbiterName when aliasId is absent", async () => {
    asUser();
    mockFindUnique.mockResolvedValue({ id: "a1", userId: null } as never);
    mockUpdate.mockResolvedValue({ id: "a1", userId: "u1" } as never);
    await POST(postReq({ rawName: "Arbiter One" }));
    expect(mockFindUnique).toHaveBeenCalledWith({ where: { normalizedName: "arbiter one" } });
  });

  test("D5.8: a rawName under no current key finds the row left under its old key holding that name", async () => {
    asUser("ARBITER", "u1");
    mockFindUnique
      .mockResolvedValueOnce(null) // current key misses
      .mockResolvedValueOnce({ id: "old", userId: null } as never);
    mockFindFirst.mockResolvedValueOnce({ id: "old" } as never);
    mockUpdate.mockResolvedValue({ id: "old", userId: "u1" } as never);
    const res = await POST(postReq({ rawName: "Arbiter One" }));
    expect(res.status).toBe(200);
    expect(mockFindFirst).toHaveBeenCalledWith({
      where: { normalizedName: "legacy:arbiter one", rawNames: { has: "Arbiter One" } },
      select: { id: true },
    });
    expect(mockFindUnique).toHaveBeenLastCalledWith({ where: { id: "old" } });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { userId: "u1", claimedAt: expect.any(Date) },
    });
  });

  test("D5.8: no row under the current or the old key answers 404 aliasNotFound", async () => {
    asUser();
    mockFindUnique.mockResolvedValueOnce(null);
    mockFindFirst.mockResolvedValueOnce(null);
    const res = await POST(postReq({ rawName: "Nobody" }));
    expect(res.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("409 aliasAlreadyClaimed when another user already owns it", async () => {
    asUser();
    mockFindUnique.mockResolvedValue({ id: "a1", userId: "someone-else" } as never);
    const res = await POST(postReq({ aliasId: "a1" }));
    expect(res.status).toBe(409);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("re-claiming your own already-claimed alias is idempotent (no write)", async () => {
    asUser("ARBITER", "u1");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: "u1" } as never);
    const res = await POST(postReq({ aliasId: "a1" }));
    expect(res.status).toBe(200);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("200 happy path claims an unclaimed alias and stamps claimedAt", async () => {
    asUser("ARBITER", "u1");
    mockFindUnique.mockResolvedValue({ id: "a1", userId: null } as never);
    mockUpdate.mockResolvedValue({ id: "a1", userId: "u1" } as never);
    const res = await POST(postReq({ aliasId: "a1" }));
    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { userId: "u1", claimedAt: expect.any(Date) },
    });
  });
});
