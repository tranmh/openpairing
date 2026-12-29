import { getCurrentUserRole } from "@/lib/current-user";

/**
 * The reports page's viewer is a SUPER_ADMIN — by the database role, never
 * the JWT claim (src/lib/current-user.ts: a promotion or demotion since the
 * last login must count). Gates the DWZ engine test report (`official-dwz`),
 * experimental and unverified (docs/plans/open-issues-after-refactoring.md A19).
 */
export async function viewerIsSuperAdmin(): Promise<boolean> {
  return (await getCurrentUserRole()) === "SUPER_ADMIN";
}
