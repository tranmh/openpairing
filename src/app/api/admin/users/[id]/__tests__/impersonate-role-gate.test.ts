import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAdmin: vi.fn(),
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: vi.fn() },
    adminAuditEvent: { create: vi.fn() },
  },
}));
vi.mock("@/lib/session-cookie", () => ({
  mintAndSetSessionCookie: vi.fn(),
}));

import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { POST } from "../impersonate/route";

const mockRequireAdmin = vi.mocked(requireAdmin);
const mockFindUnique = vi.mocked(db.user.findUnique);
const mockMint = vi.mocked(mintAndSetSessionCookie);

const admin = {
  session: {} as never,
  user: { id: "admin1", role: "ADMIN", email: "a@x", name: "Admin" } as never,
};

function call(targetId: string) {
  return POST(new Request("http://localhost/api/admin/users/x/impersonate", { method: "POST" }), {
    params: Promise.resolve({ id: targetId }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAdmin.mockResolvedValue(admin as never);
});

describe("POST /api/admin/users/[id]/impersonate — admin-tier target block", () => {
  test("ADMIN cannot impersonate a SUPER_ADMIN (privilege escalation guard)", async () => {
    // The minted cookie carries the TARGET's role. Without this block, a
    // plain ADMIN impersonating a SUPER_ADMIN gains promotion rights and
    // access to destructive SUPER_ADMIN-only jobs.
    mockFindUnique.mockResolvedValue({
      id: "sa1",
      email: "sa@x",
      name: "Root",
      role: "SUPER_ADMIN",
    } as never);

    const res = await call("sa1");
    expect(res.status).toBe(403);
    expect(mockMint).not.toHaveBeenCalled();
  });

  test("cannot impersonate an ADMIN target", async () => {
    mockFindUnique.mockResolvedValue({
      id: "a2",
      email: "a2@x",
      name: "Other Admin",
      role: "ADMIN",
    } as never);

    const res = await call("a2");
    expect(res.status).toBe(403);
    expect(mockMint).not.toHaveBeenCalled();
  });

  test("ADMIN can impersonate an ARBITER", async () => {
    mockFindUnique.mockResolvedValue({
      id: "arb1",
      email: "arb@x",
      name: "Arb",
      role: "ARBITER",
    } as never);

    const res = await call("arb1");
    expect(res.status).toBe(200);
    expect(mockMint).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "arb1",
        role: "ARBITER",
        impersonatedBy: expect.objectContaining({ id: "admin1" }),
      }),
    );
  });

  test("cannot impersonate self", async () => {
    const res = await call("admin1");
    expect(res.status).toBe(400);
    expect(mockMint).not.toHaveBeenCalled();
  });
});
