import { describe, test, expect, vi, beforeEach } from "vitest";

// POST /api/rating-lists — NATIONAL upload, format="bsb281" branch.
// Mirrors the mocking approach in malformed-body.test.ts / manage-tier-gate.test.ts.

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

// Two fixed-width BSB281 lines: membership[0:8] + name[8:39] + rating[39:43] + country[43:46].
const BSB281_LINE_1 =
  "00000001" + "Weber Hans".padEnd(31, " ") + "1500" + "GER";
const BSB281_LINE_2 =
  "00000002" + "Muster Max".padEnd(31, " ") + "1600" + "GER";
const BSB281_CONTENT = `${BSB281_LINE_1}\n${BSB281_LINE_2}\n`;

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "u@x", name: "U" } as never,
  });
  mockUpsert.mockResolvedValue({
    id: "rl1",
    type: "NATIONAL",
    validityPeriod: null,
    playerCount: 2,
    importedAt: new Date(),
  } as never);
});

describe("POST /api/rating-lists — NATIONAL upload, format=bsb281", () => {
  test("201: parses fixed-width BSB281 content and upserts via the NATIONAL path, no mapping required", async () => {
    const formData = new FormData();
    formData.set("file", new File([BSB281_CONTENT], "players.bsb", { type: "text/plain" }));
    formData.set("type", "NATIONAL");
    formData.set("format", "bsb281");

    const req = new Request("http://localhost/api/rating-lists", {
      method: "POST",
      body: formData,
    });
    const res = await POST(req);
    expect(res.status).toBe(201);

    // The CSV mapping path must not run.
    expect(mockParseNational).not.toHaveBeenCalled();

    expect(mockUpsert).toHaveBeenCalledTimes(1);
    const call = mockUpsert.mock.calls[0]![0];
    expect(call.type).toBe("NATIONAL");
    expect(call.validityPeriod).toBeNull();
    expect(call.entries).toHaveLength(2);
    expect(call.entries[0]).toMatchObject({
      name: "Weber Hans",
      rating: 1500,
      nationalId: "00000001",
      federation: "GER",
    });
  });

  test("no `mapping` field required for bsb281 (would 400 on the CSV path)", async () => {
    const formData = new FormData();
    formData.set("file", new File([BSB281_CONTENT], "players.bsb", { type: "text/plain" }));
    formData.set("type", "NATIONAL");
    formData.set("format", "bsb281");
    // Deliberately no `mapping` field set.

    const req = new Request("http://localhost/api/rating-lists", {
      method: "POST",
      body: formData,
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
  });

  test("omitting `format` still defaults to the CSV/mapping path (backward compatible)", async () => {
    const formData = new FormData();
    formData.set("file", new File(["1;Weber;2000"], "list.csv", { type: "text/csv" }));
    formData.set("type", "NATIONAL");
    formData.set("mapping", JSON.stringify({}));

    mockParseNational.mockReturnValue({ entries: [], headers: [] });

    const req = new Request("http://localhost/api/rating-lists", {
      method: "POST",
      body: formData,
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(mockParseNational).toHaveBeenCalledTimes(1);
  });

  test("skipped (too-short) lines are dropped, not errored", async () => {
    const formData = new FormData();
    formData.set("file", new File(["short line\n" + BSB281_LINE_1 + "\n"], "players.bsb", { type: "text/plain" }));
    formData.set("type", "NATIONAL");
    formData.set("format", "bsb281");

    const req = new Request("http://localhost/api/rating-lists", {
      method: "POST",
      body: formData,
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const call = mockUpsert.mock.calls[0]![0];
    expect(call.entries).toHaveLength(1);
  });
});
