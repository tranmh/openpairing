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

const FIXTURES = join(__dirname, "../../../../../lib/parsers/__tests__/fixtures");

function buildRequest(
  file: { name: string; content: string; type?: string },
  opts: Record<string, string> = {},
): Request {
  const fd = new FormData();
  const blob = new Blob([file.content], { type: file.type ?? "application/xml" });
  fd.set("file", blob, file.name);
  for (const [k, v] of Object.entries(opts)) fd.set(k, v);
  return new Request("http://localhost/api/tournaments/swi-import", { method: "POST", body: fd });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "a@b", name: "A" } as never,
  });
});

describe("POST /api/tournaments/swi-import", () => {
  test("401 unauthenticated", async () => {
    mockRequireAuth.mockResolvedValue({ error: new Response("Unauthorized", { status: 401 }) as never });
    const req = buildRequest({ name: "test.swi", content: "<tournament name=\"T\"/>" });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  test("403 PLAYER role", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "PLAYER", email: "v@b", name: "V" } as never,
    });
    const req = buildRequest({ name: "test.swi", content: "<tournament name=\"T\"/>" });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  test("403 VIEWER role (allow-list, not PLAYER-only deny)", async () => {
    mockRequireAuth.mockResolvedValue({
      session: {} as never,
      user: { id: "u1", role: "VIEWER", email: "v@b", name: "V" } as never,
    });
    const req = buildRequest({ name: "test.swi", content: "<tournament name=\"T\"/>" });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  test("400 missing file", async () => {
    const fd = new FormData();
    const req = new Request("http://localhost/api/tournaments/swi-import", { method: "POST", body: fd });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("missingFile");
  });

  test("413 oversize file", async () => {
    const big = "x".repeat(2_000_000);
    const req = buildRequest({ name: "big.swi", content: big });
    const res = await POST(req);
    expect(res.status).toBe(413);
  });

  test("400 malformed XML", async () => {
    const xml = readFileSync(join(FIXTURES, "crafted/swi-malformed.xml"), "utf-8");
    const req = buildRequest({ name: "malformed.swi", content: xml });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidSwiFile");
  });

  test("400 missing <tournament> root", async () => {
    const xml = readFileSync(join(FIXTURES, "crafted/swi-no-tournament-root.xml"), "utf-8");
    const req = buildRequest({ name: "no-root.swi", content: xml });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("invalidSwiFile");
  });

  test("201 happy path with valid SWI-XML", async () => {
    mockTransaction.mockImplementation(async (fn: unknown) => {
      const tx: Record<string, unknown> = {
        tournament: {
          create: vi.fn().mockResolvedValue({ id: "t1", publicSlug: "imported-swi-tournament" }),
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

    const swiXml = readFileSync(join(FIXTURES, "real/portal64godwz/tournament.swi"), "utf-8");
    const req = buildRequest({ name: "tournament.swi", content: swiXml });
    const res = await POST(req);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("t1");
    expect(body.publicSlug).toBe("imported-swi-tournament");
    expect(Array.isArray(body.warnings)).toBe(true);
  });
});
