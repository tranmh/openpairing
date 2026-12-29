import { describe, test, expect, vi, beforeEach } from "vitest";

// GET /api/me/profile had ZERO tests before this file (only PATCH was
// covered).

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: { user: { findUnique: vi.fn() } },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { GET } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockFindUnique = vi.mocked(db.user.findUnique);

type ResShape = { status: number; body: Record<string, unknown> };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/me/profile", () => {
  test("401 when unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({
      error: { status: 401, body: { error: "unauthorized" } } as never,
    });
    const res = (await GET(new Request("http://localhost/api/me/profile"))) as unknown as ResShape;
    expect(res.status).toBe(401);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  test("200 returns the caller's own profile scoped by id, never a passwordHash", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "ARBITER", email: "u@x", name: "U" } as never,
    });
    mockFindUnique.mockResolvedValue({
      id: "u1",
      name: "Arbiter One",
      email: "u@x",
      publicSlug: "arbiter-one",
      profileEnabled: true,
      arbiterTitle: "IA",
      arbiterFederation: "GER",
      bio: null,
      avatarUrl: null,
      bannerUrl: null,
      accentColor: null,
      socialLinks: null,
    } as never);

    const res = (await GET(new Request("http://localhost/api/me/profile"))) as unknown as ResShape;
    expect(res.status).toBe(200);
    expect(mockFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "u1" } }),
    );
    expect(res.body).not.toHaveProperty("passwordHash");
    expect(res.body).toMatchObject({ id: "u1", publicSlug: "arbiter-one" });
  });
});
