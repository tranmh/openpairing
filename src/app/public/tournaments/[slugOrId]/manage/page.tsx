import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";
import { dashboardSubpathForPublicTab } from "@/lib/url/public-url";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return {
    title: buildPageTitle({
      page: t("manage"),
      contexts: tournamentContexts(tournament),
    }),
  };
}

export default async function ManageRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ slugOrId: string }>;
  searchParams?: Promise<{ tab?: string }>;
}) {
  const { slugOrId } = await params;
  const { tab } = (await searchParams) ?? {};
  const tournament = await resolvePublicTournament(slugOrId);
  // `tab` is the public tab the viewer came from; the map is the allowlist —
  // anything unknown lands on the overview.
  redirect(`/tournaments/${tournament.id}${dashboardSubpathForPublicTab(tab)}`);
}
