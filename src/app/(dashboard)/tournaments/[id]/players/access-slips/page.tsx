import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { getTournamentAccess } from "@/lib/tournament-access";
import { SectionHelp } from "@/components/ui/section-help";
import { AccessSlipsPanel } from "@/components/tournament/access-slips/access-slips-panel";
import { slipsPrintedFor, validSlips } from "@/lib/access-slips/store";
import { slipLinkBase } from "@/lib/access-slips/link-base";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { requireTournamentPage } from "@/lib/page-guards/tournament";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("pageTitle");
  const tournament = await getTournamentMeta(id);
  if (!tournament) return {};
  return { title: buildPageTitle({ page: t("accessSlips"), contexts: tournamentContexts(tournament) }) };
}

/**
 * Access slips (docs/plans/offline-single-binary.md, Phase 4 C): one per
 * active player — in a team tournament one per team member —, printed 10 to
 * an A4 sheet. Managers only (a read-only viewer gets 404: slips are
 * credentials).
 */
export default async function AccessSlipsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireTournamentPage(id);
  const access = await getTournamentAccess(id);
  if (!access || access.readOnly) notFound();
  const tournament = await db.tournament.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      players: {
        where: { active: true },
        orderBy: { startingRank: "asc" },
        select: { id: true, name: true, startingRank: true, teamMember: { select: { team: { select: { name: true } } } } },
      },
    },
  });
  if (!tournament) notFound();
  const slips = await validSlips(id);
  const printedFor = await slipsPrintedFor(id);
  const link = slipLinkBase();
  const t = await getTranslations("accessSlip");
  return (
    <div className="space-y-4 px-4 py-6 sm:px-6 lg:px-8">
      <p className="print:hidden">
        <Link href={`/tournaments/${id}/players`} className="text-sm underline">
          {t("back")}
        </Link>
      </p>
      <h2 className="bg-h2 print:hidden">{t("pageTitle")}</h2>
      <div className="print:hidden">
        <SectionHelp text={t("help")} />
      </div>
      <AccessSlipsPanel
        tournamentId={tournament.id}
        tournamentName={tournament.name}
        offline={!link.reachable}
        initialLink={link.reachable ? { reachable: true, base: link.base } : { reachable: false, reason: link.reason }}
        initialPlayers={tournament.players.map((p) => ({
          id: p.id,
          name: p.name,
          team: p.teamMember?.team.name ?? null,
          startingRank: p.startingRank,
          slipExpiresAt: slips.get(p.id)?.toISOString() ?? null,
          printedFor: printedFor.get(p.id) ?? null,
        }))}
      />
    </div>
  );
}
