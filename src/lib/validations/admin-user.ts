import { z } from "zod";
import { ACCOUNT_ROLE } from "@/lib/roles";

/**
 * The roles a client may name. PLAYER and VIEWER are former names of the
 * ordinary account (docs/plans/one-account.md): accepted, stored as ARBITER.
 */
export const ADMIN_ASSIGNABLE_ROLES = [
  "ADMIN",
  "ARBITER",
  "PLAYER",
  "SUPER_ADMIN",
  "VIEWER",
] as const;

/** The role as stored: the former names of the ordinary account become ACCOUNT_ROLE. */
export function storedRole(role: (typeof ADMIN_ASSIGNABLE_ROLES)[number]) {
  return role === "PLAYER" || role === "VIEWER" ? ACCOUNT_ROLE : role;
}

/**
 * Body for `POST /api/admin/users` (MCP `create_user`). Granting an
 * admin-tier role (ADMIN / SUPER_ADMIN) is additionally gated to SUPER_ADMIN
 * in the route.
 */
export const adminUserCreateSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(120),
  role: z.enum(ADMIN_ASSIGNABLE_ROLES),
});
export type AdminUserCreate = z.infer<typeof adminUserCreateSchema>;

/**
 * Body for `PATCH /api/admin/users/[id]` (MCP `update_user`). Moving a user
 * into or out of the admin tier is additionally gated to SUPER_ADMIN in the
 * route.
 */
export const adminUserPatchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  role: z.enum(ADMIN_ASSIGNABLE_ROLES).optional(),
});
export type AdminUserPatch = z.infer<typeof adminUserPatchSchema>;
