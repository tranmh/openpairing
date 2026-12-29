import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/**
 * The /admin role gate: the layout protects every page under
 * `(dashboard)/admin/*`. ADMIN and SUPER_ADMIN both pass (a bare
 * `role !== "ADMIN"` once redirected SUPER_ADMIN away); PLAYER / VIEWER /
 * ARBITER go to /tournaments, no session to /login. The role is the DB row's
 * (getCurrentUserRole), never the JWT claim, which can be stale: in every case
 * below the claim says something else.
 */

const authMock = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => authMock() }));
const findUnique = vi.fn();
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
  usePathname: () => "/admin/jobs",
}));

import AdminLayout from "../layout";

function signIn(dbRole: string | null, jwtRole: string) {
  authMock.mockResolvedValue({ user: { id: "u1", role: jwtRole } });
  findUnique.mockResolvedValue(dbRole ? { role: dbRole } : null);
}

const layout = () => AdminLayout({ children: <p data-testid="child">child</p> });

beforeEach(() => vi.clearAllMocks());

describe("(dashboard)/admin/layout.tsx — role gate", () => {
  it("no session: /login", async () => {
    authMock.mockResolvedValue(null);
    await expect(layout()).rejects.toThrow("REDIRECT:/login");
  });

  it("a session whose user row is gone: /login, whatever the JWT says", async () => {
    signIn(null, "SUPER_ADMIN");
    await expect(layout()).rejects.toThrow("REDIRECT:/login");
  });

  it.each(["PLAYER", "VIEWER", "ARBITER"])(
    "DB role %s goes to /tournaments although the JWT says ADMIN",
    async (role) => {
      signIn(role, "ADMIN");
      await expect(layout()).rejects.toThrow("REDIRECT:/tournaments");
    },
  );

  it.each(["ADMIN", "SUPER_ADMIN"])(
    "DB role %s is admitted although the JWT says PLAYER",
    async (role) => {
      signIn(role, "PLAYER");
      const html = renderToStaticMarkup(await layout());
      expect(html).toContain('data-testid="child"');
      expect(html).toContain("admin.title");
      expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "u1" } }));
    },
  );
});
