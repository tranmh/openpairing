import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/current-user";
import { isAdminTier } from "@/lib/roles";

/**
 * A page under /admin. The role comes from the database, never from the JWT. Why each
 * page calls it: see `tournament.ts`.
 */
export async function requireAdminPage(): Promise<string> {
  const role = await getCurrentUserRole();
  if (!role) redirect("/login");
  if (!isAdminTier(role)) redirect("/tournaments");
  return role;
}
