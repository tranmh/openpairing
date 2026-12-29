import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LandingExplorer } from "@/components/landing/landing-explorer";
import { parseFilter, parsePage } from "@/lib/landing/explorer-state";
import { loadPublicTournamentList } from "@/lib/landing/load-tournament-list";
import { buildPageTitle, BRAND_TITLE_TEMPLATE } from "@/lib/metadata/page-title";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing");
  return {
    title: { default: buildPageTitle({ page: t("explorerHeading") }), template: BRAND_TITLE_TEMPLATE },
    description: t("subtitle"),
  };
}

// Public tournament directory — the searchable index of every PUBLISHED
// tournament on the hub. Reuses the landing explorer (grid/map/filter/paging),
// which is fed the visibility-filtered list loader.
export default async function TournamentDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("landing");
  const sp = await searchParams;

  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") params.set(k, v);
    else if (Array.isArray(v) && v.length > 0) params.set(k, v.join(","));
  }

  const filter = parseFilter(params);
  const page = parsePage(params);
  const initialList = await loadPublicTournamentList(filter, page);

  return (
    <main className="container mx-auto px-4 py-8">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </header>
      <LandingExplorer initial={initialList} />
    </main>
  );
}
