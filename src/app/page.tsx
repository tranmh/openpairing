import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/public/json-ld";
import { buildWebsiteJsonLd } from "@/lib/public/tournament-jsonld";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { Navbar } from "@/components/nav/navbar";
import { LandingIntro } from "@/components/landing/landing-intro";
import { LandingHero } from "@/components/landing/landing-hero";
import { LandingStats } from "@/components/landing/landing-stats";
import { LandingExplorer } from "@/components/landing/landing-explorer";
import { LandingSidebar } from "@/components/landing/landing-sidebar";
import { LiveTicker } from "@/components/landing/live-ticker";
import { SavedRow } from "@/components/landing/saved-row";
import { parseFilter, parsePage } from "@/lib/landing/explorer-state";
import { loadPublicTournamentList } from "@/lib/landing/load-tournament-list";
import {
  loadLandingStats,
  loadLandingActivity,
  loadLandingHighlights,
  loadLiveStandings,
  loadTournamentTimeseries,
} from "@/lib/landing/loaders";

// Filters and pages of the list are the same page to a search engine.
export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") params.set(k, v);
    else if (Array.isArray(v) && v.length > 0) params.set(k, v.join(","));
  }
  const filter = parseFilter(params);
  const page = parsePage(params);

  const [stats, initialList, activity, highlights, live, timeseries] =
    await Promise.all([
      loadLandingStats(),
      loadPublicTournamentList(filter, page),
      loadLandingActivity(),
      loadLandingHighlights(),
      loadLiveStandings(),
      loadTournamentTimeseries(),
    ]);

  const t = await getTranslations("landing");

  return (
    <div className="bg">
      <JsonLd data={buildWebsiteJsonLd({ url: getServerBaseUrl(), description: t("intro") })} />
      <Navbar />
      <LandingIntro />
      <LandingHero totalTournaments={stats.totalTournaments} />
      <LiveTicker initial={live} />
      <LandingStats stats={stats} timeseries={timeseries} />
      <div className="bg-2col">
        {/* The target of the top bar's "Tournaments". */}
        <div className="main" id="tournaments">
          <SavedRow />
          <LandingExplorer initial={initialList} />
        </div>
        <div className="side">
          <LandingSidebar activity={activity} highlights={highlights} />
        </div>
      </div>
    </div>
  );
}
