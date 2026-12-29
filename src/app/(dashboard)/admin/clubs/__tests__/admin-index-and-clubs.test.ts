import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The two trivial admin surfaces: /admin (a bare redirect to the default tab)
 * and /admin/clubs (renders the clubs admin). Both rely entirely on the shared
 * admin/layout.tsx role gate (admin-layout-role-gate.test.tsx); neither
 * re-derives a role check of its own, which is correct (a second, independent
 * check here could drift from the layout's isAdminTier() and either over- or
 * under-restrict). So neither may consult the session or the role.
 */

const { auth, getCurrentUserRole } = vi.hoisted(() => ({
  auth: vi.fn(),
  getCurrentUserRole: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ auth }));
vi.mock("@/lib/current-user", () => ({ getCurrentUserRole }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
}));
vi.mock("@/components/admin/clubs-admin", () => ({ ClubsAdmin: () => null }));

import AdminIndex from "../../page";
import AdminClubsPage from "../page";
import { ClubsAdmin } from "@/components/admin/clubs-admin";

beforeEach(() => vi.clearAllMocks());

describe("(dashboard)/admin/page.tsx — index redirect", () => {
  it("redirects to /admin/jobs, the default admin-tier landing tab, without a role check", () => {
    expect(() => AdminIndex()).toThrow("REDIRECT:/admin/jobs");
    expect(auth).not.toHaveBeenCalled();
    expect(getCurrentUserRole).not.toHaveBeenCalled();
  });
});

describe("(dashboard)/admin/clubs/page.tsx — renders the clubs admin surface", () => {
  it("renders <ClubsAdmin /> without a page-level role check", () => {
    const el = AdminClubsPage();
    expect(el.type).toBe(ClubsAdmin);
    expect(el.props).toEqual({});
    expect(auth).not.toHaveBeenCalled();
    expect(getCurrentUserRole).not.toHaveBeenCalled();
  });
});
