import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    jobRun: { findFirst: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedFindFirst = vi.mocked(db.jobRun.findFirst);
const mockedQueryRaw = vi.mocked(db.$queryRaw);

beforeEach(() => {
  vi.clearAllMocks();
  // Make findFirst + queryRaw a no-op so the SUPER_ADMIN happy path can
  // resolve all the way through.
  mockedFindFirst.mockResolvedValue(null as never);
  mockedQueryRaw.mockResolvedValue([] as never);
});

function asRole(id: string, role: string) {
  mockedAuth.mockResolvedValue({ user: { id } } as never);
  mockedFindUnique.mockResolvedValue({
    id, role, email: "u@x", name: "U",
  } as never);
}

type ResShape = { status: number; body: Record<string, unknown> };

describe("GET /api/admin/system — SUPER_ADMIN only", () => {
  test("403 for plain ADMIN (system probe leaks env-var presence)", async () => {
    asRole("a1", "ADMIN");
    const { GET } = await import("../../system/route");
    const res = (await GET(new Request("http://localhost/api/admin/system"))) as unknown as ResShape;
    expect(res.status).toBe(403);
  });

  test("200 for SUPER_ADMIN", async () => {
    asRole("su1", "SUPER_ADMIN");
    const { GET } = await import("../../system/route");
    const res = (await GET(new Request("http://localhost/api/admin/system"))) as unknown as ResShape;
    expect(res.status).toBe(200);
  });

  test("403 for ARBITER", async () => {
    asRole("ar1", "ARBITER");
    const { GET } = await import("../../system/route");
    const res = (await GET(new Request("http://localhost/api/admin/system"))) as unknown as ResShape;
    expect(res.status).toBe(403);
  });

  test("403 for PLAYER", async () => {
    asRole("p1", "PLAYER");
    const { GET } = await import("../../system/route");
    const res = (await GET(new Request("http://localhost/api/admin/system"))) as unknown as ResShape;
    expect(res.status).toBe(403);
  });

  test("403 for VIEWER", async () => {
    asRole("v1", "VIEWER");
    const { GET } = await import("../../system/route");
    const res = (await GET(new Request("http://localhost/api/admin/system"))) as unknown as ResShape;
    expect(res.status).toBe(403);
  });

  test("401 for unauthenticated", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const { GET } = await import("../../system/route");
    const res = (await GET(new Request("http://localhost/api/admin/system"))) as unknown as ResShape;
    expect(res.status).toBe(401);
  });
});
