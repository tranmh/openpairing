import { describe, test, expect, vi, beforeEach } from "vitest";

// BUG-026: POST /api/rating-lists had two malformed-JSON-to-500 spots
// (same class as BUG-018/019/013-017/025):
//  1. The `application/json` branch ran `await request.json()` bare —
//     a malformed body throws a SyntaxError (not a ZodError), falling
//     through to the generic 500.
//  2. The multipart branch's national-list path ran
//     `JSON.parse(mappingStr)` bare on a form field the caller controls —
//     a malformed `mapping` value throws the same way.

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/api-error", () => ({
  errorResponse: (status: number, message: string) => Response.json({ error: message }, { status }),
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
vi.mock("@/lib/clubs/refresh-clubs", () => ({
  refreshClubsSafe: vi.fn(async () => {}),
}));
vi.mock("@/lib/db", () => ({
  db: { ratingList: { findMany: vi.fn(), findUnique: vi.fn(), delete: vi.fn() } },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { upsertRatingList } from "@/lib/rating-lists/import-list";
import { parseNationalList } from "@/lib/rating-lists/national-parser";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockUpsert = vi.mocked(upsertRatingList);
const mockParseNational = vi.mocked(parseNationalList);

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "u@x", name: "U" } as never,
  });
});

describe("POST /api/rating-lists — malformed JSON body (BUG-026)", () => {
  test("application/json branch: malformed body returns 400, not 500", async () => {
    const req = new Request("http://localhost/api/rating-lists", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  test("multipart branch: malformed `mapping` field returns 400, not 500", async () => {
    const formData = new FormData();
    formData.set("file", new File(["1;Weber;2000"], "list.csv", { type: "text/csv" }));
    formData.set("type", "NATIONAL");
    formData.set("mapping", "{not-json");

    const req = new Request("http://localhost/api/rating-lists", {
      method: "POST",
      body: formData,
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockParseNational).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});
