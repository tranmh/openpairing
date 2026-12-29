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
  },
}));
vi.mock("@/lib/jobs/runner", () => ({
  startJobInBackground: vi.fn(async () => ({ id: "job-1" })),
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { startJobInBackground } from "@/lib/jobs/runner";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedStart = vi.mocked(startJobInBackground);

beforeEach(() => {
  vi.clearAllMocks();
});

function asRole(id: string, role: string) {
  mockedAuth.mockResolvedValue({ user: { id } } as never);
  mockedFindUnique.mockResolvedValue({
    id, role, email: "u@x", name: "U",
  } as never);
}

type ResShape = { status: number; body: Record<string, unknown> };

describe("POST /api/admin/jobs/backup-purge — SUPER_ADMIN only", () => {
  test("403 for plain ADMIN (destructive job)", async () => {
    asRole("a1", "ADMIN");
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://localhost/api/admin/jobs/backup-purge", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockedStart).not.toHaveBeenCalled();
  });

  test("202 for SUPER_ADMIN", async () => {
    asRole("su1", "SUPER_ADMIN");
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://localhost/api/admin/jobs/backup-purge", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(202);
    expect(mockedStart).toHaveBeenCalledOnce();
  });

  test("403 for ARBITER", async () => {
    asRole("ar1", "ARBITER");
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://localhost/api/admin/jobs/backup-purge", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(403);
    expect(mockedStart).not.toHaveBeenCalled();
  });

  test("401 for unauthenticated", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const { POST } = await import("../route");
    const res = (await POST(new Request("http://localhost/api/admin/jobs/backup-purge", { method: "POST" }))) as unknown as ResShape;
    expect(res.status).toBe(401);
    expect(mockedStart).not.toHaveBeenCalled();
  });
});
