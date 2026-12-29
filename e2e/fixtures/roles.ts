/**
 * Role-coverage fixtures.
 *
 * The base/admin fixtures only seed ARBITER and ADMIN. The role-separation
 * merges (PLAYER/ARBITER + VIEWER/SUPER_ADMIN) introduced three more roles
 * we need to drive in tests: PLAYER, SUPER_ADMIN, VIEWER. PLAYER is created
 * via `/api/auth/register` (no role param → defaults to PLAYER); SUPER_ADMIN
 * and VIEWER are direct DB inserts because the public signup route rejects
 * them (intentional security boundary).
 *
 * This fixture keeps fresh APIRequestContexts per role so cookie state stays
 * isolated, matching how `arbiterFactory` in base.ts handles second arbiters.
 */
import { test as base, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../drivers/api-driver";
import { uniqueId } from "../helpers/unique-id";
import {
  createUserDirectly,
  promoteToArbiter,
  deleteUserCascade,
} from "../helpers/db-admin";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const PASSWORD = "Test123!";

export type RoleIdentity = {
  driver: ApiDriver;
  email: string;
  name: string;
  context: APIRequestContext;
};

type RoleFactory = (
  role: "PLAYER" | "ARBITER" | "ADMIN" | "SUPER_ADMIN" | "VIEWER",
) => Promise<RoleIdentity>;

type RolesFixtures = {
  /**
   * Factory that creates a freshly-authenticated user with the given role.
   *
   * - PLAYER: self-registers via /api/auth/register (no role param ⇒ default).
   * - ARBITER: self-registers, then promotes via direct DB update.
   * - ADMIN / SUPER_ADMIN / VIEWER: direct DB insert (public signup rejects).
   *
   * Returns a driver bound to the new user's session plus the email/name
   * for later DB assertions / cleanup. The caller is responsible for
   * cleanup via `deleteUserCascade(identity.email)` if desired — the
   * fixture itself disposes the per-user APIRequestContext on teardown
   * but leaves the User row in place (matches how `arbiterFactory` works).
   */
  roleFactory: RoleFactory;
};

export const test = base.extend<RolesFixtures>({
  roleFactory: async ({ playwright }, use) => {
    const contexts: APIRequestContext[] = [];
    await use(async (role) => {
      const ctx = await playwright.request.newContext({
        baseURL: BASE_URL,
        extraHTTPHeaders: { Accept: "application/json" },
      });
      contexts.push(ctx);
      const unique = uniqueId();
      const email = `${role.toLowerCase()}-${unique}@test.local`;
      const name = `${role} ${unique}`;
      const driver = new ApiDriver(ctx, BASE_URL);

      if (role === "PLAYER") {
        await driver.registerUser(name, email, PASSWORD);
      } else if (role === "ARBITER") {
        await driver.registerUser(name, email, PASSWORD);
        await promoteToArbiter(email);
      } else {
        await createUserDirectly({ email, name, password: PASSWORD, role });
      }
      await driver.login(email, PASSWORD);
      return { driver, email, name, context: ctx };
    });
    for (const ctx of contexts) await ctx.dispose();
  },
});

export { expect, deleteUserCascade };
