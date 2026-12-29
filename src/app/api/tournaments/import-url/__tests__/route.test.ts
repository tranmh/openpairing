import { describe, test, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/db", () => ({
  db: {
    $transaction: vi.fn(),
    tournament: { create: vi.fn() },
    player: { create: vi.fn() },
    round: { create: vi.fn() },
    pairing: { create: vi.fn() },
    tiebreakConfig: { createMany: vi.fn() },
  },
}));
vi.mock("@/lib/ingest/fetch-guarded", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ingest/fetch-guarded")>();
  return { ...actual, fetchText: vi.fn() };
});

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { fetchText, IngestFetchError } from "@/lib/ingest/fetch-guarded";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockTransaction = vi.mocked(db.$transaction);
const mockFetchText = vi.mocked(fetchText);

const TRF_FIXTURES = join(__dirname, "../../../../../lib/trf/__tests__/fixtures");
function readTrf(rel: string): string {
  return readFileSync(join(TRF_FIXTURES, rel), "utf-8");
}

function buildRequest(body: unknown): Request {
  return new Request("http://localhost/api/tournaments/import-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function mockSuccessfulTransaction() {
  mockTransaction.mockImplementation(async (fn: unknown) => {
    const tx: Record<string, unknown> = {
      tournament: {
        create: vi.fn().mockResolvedValue({ id: "t1", publicSlug: "imported-from-url" }),
      },
      player: {
        create: vi.fn().mockImplementation(({ data }: { data: { startingRank: number } }) =>
          Promise.resolve({ id: `p${data.startingRank}` }),
        ),
      },
      round: {
        create: vi.fn().mockImplementation(({ data }: { data: { roundNumber: number } }) =>
          Promise.resolve({ id: `r${data.roundNumber}` }),
        ),
      },
      pairing: { create: vi.fn().mockResolvedValue({ id: "pair1" }) },
      tiebreakConfig: { createMany: vi.fn().mockResolvedValue({ count: 3 }) },
    };
    return (fn as (tx: unknown) => Promise<unknown>)(tx);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
  });
});

describe("POST /api/tournaments/import-url", () => {
  test("401 unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({
      error: new Response("Unauthorized", { status: 401 }) as never,
    });
    const res = await POST(buildRequest({ url: "https://example.com/t.trf" }));
    expect(res.status).toBe(401);
    expect(mockFetchText).not.toHaveBeenCalled();
  });

  test("403 for a PLAYER role", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "PLAYER", email: "v@b", name: "V" } as never,
    });
    const res = await POST(buildRequest({ url: "https://example.com/t.trf" }));
    expect(res.status).toBe(403);
    expect(mockFetchText).not.toHaveBeenCalled();
  });

  test("400 on malformed JSON body", async () => {
    const res = await POST(buildRequest("{not json"));
    expect(res.status).toBe(400);
  });

  test("400 when url is missing/invalid", async () => {
    expect((await POST(buildRequest({ ratedFide: true }))).status).toBe(400);
    expect((await POST(buildRequest({ url: "not-a-url" }))).status).toBe(400);
    expect(mockFetchText).not.toHaveBeenCalled();
  });

  test("invalid options → 400 invalidOptions, details is the Zod issues array", async () => {
    const res = await POST(buildRequest({ url: "not-a-url" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidOptions");
    expect(Array.isArray(body.details)).toBe(true);
  });

  test("400 when the URL is blocked (SSRF guard)", async () => {
    mockFetchText.mockRejectedValue(new IngestFetchError("BLOCKED_URL", "blocked"));
    const res = await POST(buildRequest({ url: "https://internal.invalid/t.trf" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("BLOCKED_URL");
  });

  test("502 on an upstream HTTP error", async () => {
    mockFetchText.mockRejectedValue(new IngestFetchError("HTTP_ERROR", "HTTP 500"));
    const res = await POST(buildRequest({ url: "https://example.com/t.trf" }));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.code).toBe("HTTP_ERROR");
  });

  test("400 when the fetched file is a team TRF", async () => {
    mockFetchText.mockResolvedValue({
      text: readTrf("real/echecs-trf/trf26_team.trf"),
      contentType: "text/plain",
      lastModified: null,
    });
    const res = await POST(buildRequest({ url: "https://example.com/team.trf" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("TEAM_TOURNAMENT");
  });

  test("201 happy path — fetches, parses, and creates the tournament", async () => {
    mockFetchText.mockResolvedValue({
      text: readTrf("real/echecs-trf/dutch_2025_C5.trf"),
      contentType: "text/plain",
      lastModified: null,
    });
    mockSuccessfulTransaction();

    const res = await POST(buildRequest({ url: "https://example.com/dutch.trf" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("t1");
    expect(body.publicSlug).toBe("imported-from-url");
    expect(Array.isArray(body.warnings)).toBe(true);
    expect(mockFetchText).toHaveBeenCalledWith("https://example.com/dutch.trf");
  });
});
