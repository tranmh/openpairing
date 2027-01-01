import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Projector } from "@/components/hall/projector";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getPairingsSnapshot } from "@/lib/kiosk/snapshots";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { PUBLISHED_TOURNAMENT_WHERE } from "@/lib/public/published-filter";
import { getTournamentAccess } from "@/lib/tournament-access";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hall");
  return { title: buildPageTitle({ page: t("projector") }) };
}

/**
 * The hall's projector view (docs/plans/hall-print-and-projector.md): every
 * pairing of the current round on one screen, for a published tournament open
 * to anyone, for any other to who may open it in the dashboard.
 */
export default async function ProjectorPage({ params }: { params: Promise<{ slugOrId: string }> }) {
  const { slugOrId } = await params;
  const tournament = await db.tournament.findFirst({ where: { OR: [{ id: slugOrId }, { publicSlug: slugOrId }] }, select: { id: true } });
  if (!tournament) notFound();
  const published = await db.tournament.findFirst({ where: { id: tournament.id, ...PUBLISHED_TOURNAMENT_WHERE }, select: { id: true } });
  if (!published && !(await getTournamentAccess(tournament.id))) {
    const session = await auth();
    if (!session?.user?.id) redirect(`/login?next=${encodeURIComponent(`/projector/${slugOrId}`)}`);
    notFound();
  }
  const api = `/api/${published ? "public/" : ""}tournaments/${tournament.id}`;
  return <Projector initial={await getPairingsSnapshot(tournament.id)} snapshotUrl={`${api}/snapshot/pairings`} clockUrl={`${api}/clock`} />;
}
