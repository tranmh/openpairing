import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  isAdminTier: (role: string) => role === "ADMIN" || role === "SUPER_ADMIN",
}));
vi.mock("@/lib/db", () => ({
  db: { user: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/session-cookie", () => ({
  mintAndSetSessionCookie: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { POST } from "../end-impersonation/route";

const mockAuth = vi.mocked(auth);
const mockFindUnique = vi.mocked(db.user.findUnique);
const mockMint = vi.mocked(mintAndSetSessionCookie);

function impersonatedSession() {
  return {
    user: {
      id: "arb1",
      email: "arb@x",
      name: "Arb",
      impersonatedBy: { id: "orig1", name: "Orig", email: "orig@x" },
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue(impersonatedSession() as never);
});

describe("POST /api/auth/end-impersonation — admin-tier restore", () => {
  test("SUPER_ADMIN can end impersonation (was locked out by the ADMIN-only check)", async () => {
    mockFindUnique.mockResolvedValue({
      id: "orig1",
      email: "orig@x",
      name: "Orig",
      role: "SUPER_ADMIN",
    } as never);

    const res = await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }));
    expect(res.status).toBe(200);
    expect(mockMint).toHaveBeenCalledWith(
      expect.objectContaining({ id: "orig1", role: "SUPER_ADMIN" }),
    );
  });

  test("ADMIN can end impersonation", async () => {
    mockFindUnique.mockResolvedValue({
      id: "orig1",
      email: "orig@x",
      name: "Orig",
      role: "ADMIN",
    } as never);

    const res = await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }));
    expect(res.status).toBe(200);
    expect(mockMint).toHaveBeenCalledWith(
      expect.objectContaining({ id: "orig1", role: "ADMIN" }),
    );
  });

  test("403 when the original account was demoted below admin tier", async () => {
    mockFindUnique.mockResolvedValue({
      id: "orig1",
      email: "orig@x",
      name: "Orig",
      role: "ARBITER",
    } as never);

    const res = await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }));
    expect(res.status).toBe(403);
    expect(mockMint).not.toHaveBeenCalled();
  });

  test("400 when there is no active impersonation", async () => {
    mockAuth.mockResolvedValue({ user: { id: "u1", email: "u@x" } } as never);
    const res = await POST(new Request("http://localhost/api/auth/end-impersonation", { method: "POST" }));
    expect(res.status).toBe(400);
  });
});
