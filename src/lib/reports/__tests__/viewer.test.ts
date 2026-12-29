// Who sees the DWZ engine test report: a SUPER_ADMIN by the DATABASE role
// (src/lib/current-user.ts: UI gates use the DB role alone, never the JWT
// claim, which is stale after a promotion or a demotion).
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
const findUnique = vi.fn();
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));

import { viewerIsSuperAdmin } from "../viewer";

function signIn(jwtRole: string, dbRole: string | null) {
  authMock.mockResolvedValue({ user: { id: "u1", role: jwtRole } });
  findUnique.mockResolvedValue(dbRole ? { role: dbRole } : null);
}

beforeEach(() => vi.clearAllMocks());

describe("viewerIsSuperAdmin", () => {
  it("promoted to SUPER_ADMIN since the last login (JWT still ADMIN or ARBITER): allowed", async () => {
    signIn("ADMIN", "SUPER_ADMIN");
    expect(await viewerIsSuperAdmin()).toBe(true);
    signIn("ARBITER", "SUPER_ADMIN");
    expect(await viewerIsSuperAdmin()).toBe(true);
  });

  it("demoted since the last login (JWT still SUPER_ADMIN): refused", async () => {
    signIn("SUPER_ADMIN", "ADMIN");
    expect(await viewerIsSuperAdmin()).toBe(false);
    signIn("SUPER_ADMIN", "ARBITER");
    expect(await viewerIsSuperAdmin()).toBe(false);
  });

  it("a plain ADMIN and a deleted user: refused", async () => {
    signIn("ADMIN", "ADMIN");
    expect(await viewerIsSuperAdmin()).toBe(false);
    signIn("SUPER_ADMIN", null);
    expect(await viewerIsSuperAdmin()).toBe(false);
  });
});
