import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { loadClubRatingAccess } from "@/lib/auth-helpers";
import { requireCurrentLeagueSession } from "@/lib/page-guards/league";

/** The guard of the club area: members and admins of the club; anyone else gets a 404. `path` = the page's, below the club. */
export async function clubPageAccess(clubId: string, path: string, adminOnly = false) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent(`/league/my/clubs/${clubId}${path}`)}`);
  await requireCurrentLeagueSession();
  const role = (session.user as { role?: string }).role ?? "";
  const access = await loadClubRatingAccess(clubId, { id: session.user.id, role });
  if (!access || (!access.isAdmin && (adminOnly || !access.member))) notFound();
  return { ...access, userId: session.user.id, role };
}
