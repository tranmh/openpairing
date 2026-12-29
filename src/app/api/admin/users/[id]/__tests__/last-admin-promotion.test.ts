import { describe, test, expect, vi, beforeEach } from "vitest";

// BUG-023: the last-admin guard in PATCH /api/admin/users/[id] fired on
// `target.role === "ADMIN" && role !== "ADMIN"` — true for BOTH a demotion
// out of the admin tier (ADMIN -> ARBITER/PLAYER/VIEWER, correctly blocked)
// AND a promotion WITHIN the tier (ADMIN -> SUPER_ADMIN, incorrectly
// blocked). Promoting the sole remaining ADMIN to SUPER_ADMIN does not
// shrink the admin tier at all, so it must never trip "cannotDemoteLastAdmin".

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => {
  const db = {
    user: {
      findUnique: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    tournament: { count: vi.fn() },
    adminAuditEvent: { create: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
  };
  return { db };
});

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

const mockedAuth = vi.mocked(auth);
const mockedFindUnique = vi.mocked(db.user.findUnique);
const mockedCount = vi.mocked(db.user.count);
const mockedUpdate = vi.mocked(db.user.update);

type ResShape = { status: number; body: { error?: string } };

function call(req: Request, id: string) {
  return import("../route").then(({ PATCH }) =>
    PATCH(req, { params: Promise.resolve({ id }) }) as Promise<ResShape>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PATCH /api/admin/users/[id] — last-admin guard scope (BUG-023)", () => {
  test("SUPER_ADMIN promoting the sole remaining ADMIN to SUPER_ADMIN succeeds (not a tier-shrinking demotion)", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "su-1" } } as never);
    mockedFindUnique.mockImplementation((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "su-1") {
        return { id: "su-1", role: "SUPER_ADMIN", email: "su@x", name: "Super", isSystemAdmin: true };
      }
      if (where.id === "target-1") {
        return { id: "target-1", role: "ADMIN", email: "t@x", name: "T", isSystemAdmin: false };
      }
      return null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);
    // Only ONE admin exists — the exact scenario the guard misfires on.
    mockedCount.mockResolvedValue(1);
    mockedUpdate.mockResolvedValue({ id: "target-1", role: "SUPER_ADMIN" } as never);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "SUPER_ADMIN" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await call(req, "target-1");

    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalled();
  });

  test("demoting the sole remaining ADMIN out of the tier is still blocked", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "su-1" } } as never);
    mockedFindUnique.mockImplementation((async ({ where }: { where: { id?: string } }) => {
      if (where.id === "su-1") {
        return { id: "su-1", role: "SUPER_ADMIN", email: "su@x", name: "Super", isSystemAdmin: true };
      }
      if (where.id === "target-1") {
        return { id: "target-1", role: "ADMIN", email: "t@x", name: "T", isSystemAdmin: false };
      }
      return null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);
    mockedCount.mockResolvedValue(1);

    const req = new Request("http://localhost/api/admin/users/target-1", {
      method: "PATCH",
      body: JSON.stringify({ role: "ARBITER" }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await call(req, "target-1");

    expect(res.status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});
