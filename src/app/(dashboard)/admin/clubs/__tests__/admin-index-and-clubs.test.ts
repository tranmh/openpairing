import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The two trivial admin surfaces: /admin (a bare redirect to the default tab)
 * and /admin/clubs (renders the clubs admin for the admin tier, through the
 * same guard as the layout: `lib/page-guards/admin.ts`).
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
  it("renders <ClubsAdmin /> for the admin tier only", async () => {
    vi.mocked(getCurrentUserRole).mockResolvedValue("ADMIN");
    const el = await AdminClubsPage();
    expect(el.type).toBe(ClubsAdmin);
    expect(el.props).toEqual({});
    vi.mocked(getCurrentUserRole).mockResolvedValue("PLAYER");
    await expect(AdminClubsPage()).rejects.toThrow("REDIRECT:/tournaments");
  });
});
