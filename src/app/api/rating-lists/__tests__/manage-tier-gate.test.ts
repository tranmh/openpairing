import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) =>
    Response.json({ error: message }, { status }),
}));
vi.mock("@/lib/rating-lists/fide-parser", () => ({
  fetchAndParseFideList: vi.fn(),
  parseFideZip: vi.fn(),
}));
vi.mock("@/lib/rating-lists/national-parser", () => ({
  parseNationalList: vi.fn(),
}));
vi.mock("@/lib/rating-lists/import-list", () => ({
  upsertRatingList: vi.fn(),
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
import { POST } from "../route";
import { DELETE } from "../[id]/route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockDelete = vi.mocked(db.ratingList.delete);
const mockFindUnique = vi.mocked(db.ratingList.findUnique);

function asUser(role: string) {
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role, email: "u@x", name: "U" } as never,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFindUnique.mockResolvedValue({ id: "rl1" } as never);
  mockDelete.mockResolvedValue({ id: "rl1" } as never);
});

describe("POST /api/rating-lists — manage-tier gate", () => {
  test("VIEWER cannot import rating lists", async () => {
    asUser("VIEWER");
    const res = await POST(
      new Request("http://localhost/api/rating-lists", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "FIDE_STANDARD" }),
      }),
    );
    expect(res.status).toBe(403);
  });

  test("PLAYER cannot import rating lists", async () => {
    asUser("PLAYER");
    const res = await POST(
      new Request("http://localhost/api/rating-lists", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "FIDE_STANDARD" }),
      }),
    );
    expect(res.status).toBe(403);
  });
});

describe("DELETE /api/rating-lists/[id] — manage-tier gate", () => {
  test("VIEWER cannot delete rating lists", async () => {
    asUser("VIEWER");
    const res = await DELETE(new Request("http://localhost/api/rating-lists/rl1", { method: "DELETE" }), {
      params: Promise.resolve({ id: "rl1" }),
    });
    expect(res.status).toBe(403);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test("PLAYER cannot delete rating lists", async () => {
    asUser("PLAYER");
    const res = await DELETE(new Request("http://localhost/api/rating-lists/rl1", { method: "DELETE" }), {
      params: Promise.resolve({ id: "rl1" }),
    });
    expect(res.status).toBe(403);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
