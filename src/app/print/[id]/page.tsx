import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PrintView } from "@/components/hall/print-view";
import { SlipsView } from "@/components/hall/slips-view";
import { MatchSheet } from "@/components/match-format/match-sheet";
import { PublicMatchView } from "@/components/match-format/public-match";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { loadPrintPairings, loadPrintStandings } from "@/lib/hall/load-print";
import { loadPrintSlips } from "@/lib/hall/load-slips";
import { loadPublicBracket, publicMatchOf } from "@/lib/knockout/load-public-bracket";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { getTournamentAccess } from "@/lib/tournament-access";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; round?: string; category?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  const { view } = await searchParams;
  if (!(await getTournamentAccess(id))) return {};
  const t = await getTranslations("hall");
  const tournament = await getTournamentMeta(id);
  return { title: buildPageTitle({ page: t(view === "standings" ? "printStandings" : view === "slips" ? "printSlips" : view === "match" ? "matchSheet" : "printPairings"), contexts: tournament ? tournamentContexts(tournament) : [] }) };
}

/**
 * The notice board's print-out of a round's pairings or the table after it
 * (docs/plans/hall-print-and-projector.md): outside the dashboard layout, so
 * no menu reaches the paper; for everyone who may open the tournament in the
 * dashboard.
 */
export default async function PrintPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { view, round: roundParam, category } = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?next=${encodeURIComponent(`/print/${id}?view=${view === "standings" || view === "slips" || view === "match" ? view : "pairings"}`)}`);
  if (!(await getTournamentAccess(id))) notFound();
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, select: { name: true, isMatch: true } });
  const parsed = Number.parseInt(roundParam ?? "", 10);
  const round = parsed > 0 ? parsed : undefined;

  if (view === "standings") {
    const data = await loadPrintStandings(id, round, category);
    return data ? <PrintView tournamentName={tournament.name} content={{ view, data, categoryId: data.category ? (category ?? null) : null }} /> : <Nothing message="standings.noCompletedRounds" />;
  }
  if (view === "slips") {
    const data = await loadPrintSlips(id, round);
    return data ? <SlipsView tournamentName={tournament.name} data={data} /> : <Nothing message="kiosk.noPairingsYet" />;
  }
  if (view === "match" && tournament.isMatch) {
    return (
      <MatchSheet tournamentName={tournament.name}>
        <PublicMatchView match={publicMatchOf(await loadPublicBracket(id))} />
      </MatchSheet>
    );
  }
  const data = await loadPrintPairings(id, round);
  return data ? <PrintView tournamentName={tournament.name} content={{ view: "pairings", data }} /> : <Nothing message="kiosk.noPairingsYet" />;
}

async function Nothing({ message }: { message: "standings.noCompletedRounds" | "kiosk.noPairingsYet" }) {
  const t = await getTranslations();
  return <p className="p-8">{t(message)}</p>;
}
