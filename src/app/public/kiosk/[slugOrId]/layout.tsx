import type { Metadata } from "next";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getPublicTournamentMeta, tournamentContexts } from "@/lib/metadata/tournament-meta";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slugOrId: string }>;
}): Promise<Metadata> {
  const { slugOrId } = await params;
  const tournament = await getPublicTournamentMeta(slugOrId);
  if (!tournament) return {};
  return { title: buildPageTitle({ contexts: tournamentContexts(tournament) }) };
}

// Minimal layout for kiosk routes. Sibling to the chromed /public/tournaments/
// layout so the kiosk renders without nav, breadcrumbs, or print banner.
//
// Kiosk uses the cream "Board Grid" paper palette like the rest of the app
// (the user explicitly vetoed a dark kiosk theme). The dark band at the top
// of each kiosk page is just `.bg-kiosk-head`, not a full inverted shell.
export default function KioskLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="min-h-screen">{children}</div>;
}
