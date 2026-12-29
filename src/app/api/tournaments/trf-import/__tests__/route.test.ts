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

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockTransaction = vi.mocked(db.$transaction);

const FIXTURES = join(__dirname, "../../../../../lib/trf/__tests__/fixtures");

function buildRequest(file: { name: string; content: string; type?: string }, opts: Record<string, string> = {}): Request {
  const fd = new FormData();
  const blob = new Blob([file.content], { type: file.type ?? "text/plain" });
  fd.set("file", blob, file.name);
  for (const [k, v] of Object.entries(opts)) fd.set(k, v);
  return new Request("http://localhost/api/tournaments/trf-import", { method: "POST", body: fd });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
  });
});

describe("POST /api/tournaments/trf-import", () => {
  test("401 unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ error: new Response("Unauthorized", { status: 401 }) as never });
    const req = buildRequest({ name: "test.trf", content: "012 Test\n" });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  test("403 PLAYER role", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "PLAYER", email: "v@b", name: "V" } as never,
    });
    const req = buildRequest({ name: "test.trf", content: "012 Test\n" });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  test("403 VIEWER role (allow-list, not PLAYER-only deny)", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "VIEWER", email: "v@b", name: "V" } as never,
    });
    const req = buildRequest({ name: "test.trf", content: "012 Test\n" });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  test("400 missing file", async () => {
    const fd = new FormData();
    const req = new Request("http://localhost/api/tournaments/trf-import", { method: "POST", body: fd });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("missingFile");
  });

  test("413 oversize file", async () => {
    const big = "x".repeat(2_000_000);
    const req = buildRequest({ name: "big.trf", content: big });
    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  test("400 malformed/empty TRF", async () => {
    // An empty TRF - parse() returns a Tournament with no players, fails structural validation.
    const req = buildRequest({ name: "empty.trf", content: "" });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  test("400 team TRF rejected", async () => {
    const teamTrf = readFileSync(join(FIXTURES, "real/echecs-trf/trf26_team.trf"), "utf-8");
    const req = buildRequest({ name: "team.trf", content: teamTrf });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/team/i);
    expect(body.code).toBe("TEAM_TOURNAMENT");
  });

  test("400 knockout TRF rejected", async () => {
    const koTrf = readFileSync(join(FIXTURES, "crafted/knockout.trf"), "utf-8");
    const req = buildRequest({ name: "knockout.trf", content: koTrf });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("KNOCKOUT_TOURNAMENT");
    expect(body.error).toMatch(/knock|k\.-o\./i);
  });

  test("201 happy path with valid Swiss TRF", async () => {
    mockTransaction.mockImplementation(async (fn: unknown) => {
      // Simulate a transaction that returns a created tournament.
      // The transaction function itself does many writes; we mock the tx object.
      const tx: Record<string, unknown> = {
        tournament: {
          create: vi.fn().mockResolvedValue({ id: "t1", publicSlug: "imported-tournament" }),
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

    const trfText = readFileSync(join(FIXTURES, "real/echecs-trf/dutch_2025_C5.trf"), "utf-8");
    const req = buildRequest({ name: "dutch.trf", content: trfText });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("t1");
    expect(body.publicSlug).toBe("imported-tournament");
    expect(Array.isArray(body.warnings)).toBe(true);
  });
});
