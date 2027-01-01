import { isAdminTier } from "@/lib/roles";

/** The label (namespace `nav`) of an account's role: administrators, else a user like everyone. */
export function roleLabelKey(role: string): "roleSuperAdmin" | "roleAdmin" | "roleUser" {
  if (role === "SUPER_ADMIN") return "roleSuperAdmin";
  return isAdminTier(role) ? "roleAdmin" : "roleUser";
}
