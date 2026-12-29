import { z } from "zod";

/** Every assignable user role (mirrors the Prisma `UserRole` enum). */
export const ADMIN_ASSIGNABLE_ROLES = [
  "ADMIN",
  "ARBITER",
  "PLAYER",
  "SUPER_ADMIN",
  "VIEWER",
] as const;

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
