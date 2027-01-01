import { describe, test, expect, vi, beforeEach } from "vitest";

// GET /api/rating-lists had zero direct tests (only POST/DELETE role gates
// were covered in admin-gate.test.ts); DELETE /[id] was missing its
// 404 edge.

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => {
  const isAdminTier = (role: string) => role === "ADMIN" || role === "SUPER_ADMIN";
  const requireAuth = vi.fn();
  return {
    isAdminTier,
    requireAuth,
    requireAdmin: async () => {
      const result = await requireAuth();
      return result.error || isAdminTier(result.user.role)
        ? result
        : { error: Response.json({ error: "forbidden" }, { status: 403 }) };
    },
  };
});
vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) => Response.json({ error: message }, { status }),
}));
vi.mock("@/lib/db", () => ({
  db: {
    ratingList: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { GET } from "../route";
import { DELETE } from "../[id]/route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindMany = vi.mocked(db.ratingList.findMany);
const mockFindUnique = vi.mocked(db.ratingList.findUnique);
const mockDelete = vi.mocked(db.ratingList.delete);

function asUser(role = "ARBITER") {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "U" } as never,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/rating-lists", () => {
  const getReq = (qs = "") =>
    new Request(`http://localhost/api/rating-lists${qs}`);

  test("401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ error: new Response(null, { status: 401 }) as never });
    const res = await GET(getReq());
    expect(res.status).toBe(401);
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  test("200 lists rating lists ordered by importedAt desc (any authenticated role, read-only)", async () => {
    asUser("PLAYER");
    mockFindMany.mockResolvedValue([
      { id: "rl1", type: "FIDE_STANDARD", validityPeriod: "2026-01", importedAt: new Date(), playerCount: 100 },
    ] as never);
    const res = await GET(getReq());
    expect(res.status).toBe(200);
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { importedAt: "desc" } }),
    );
  });

  test("default: no playerCount filter — admin table must see half-imported ghosts", async () => {
    asUser("ADMIN");
    mockFindMany.mockResolvedValue([] as never);
    await GET(getReq());
    const args = mockFindMany.mock.calls[0]![0] as { where?: unknown };
    expect(args.where).toBeUndefined();
  });

  test("?nonEmpty=1 filters playerCount > 0 (arbiter update-ratings dropdown)", async () => {
    asUser("ARBITER");
    mockFindMany.mockResolvedValue([] as never);
    await GET(getReq("?nonEmpty=1"));
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { playerCount: { gt: 0 } } }),
    );
  });
});

describe("DELETE /api/rating-lists/[id] — 404 edge", () => {
  test("404 ratingListNotFound when the id does not exist", async () => {
    asUser("ADMIN");
    mockFindUnique.mockResolvedValue(null as never);
    const res = await DELETE(
      new Request("http://localhost/api/rating-lists/ghost", { method: "DELETE" }),
      { params: Promise.resolve({ id: "ghost" }) },
    );
    expect(res.status).toBe(404);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
