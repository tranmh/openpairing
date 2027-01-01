import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { GroupSheets } from "@/components/wam/group-sheets";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { getTournamentMeta } from "@/lib/metadata/dashboard-meta";
import { tournamentContexts } from "@/lib/metadata/tournament-meta";
import { getTournamentAccess } from "@/lib/tournament-access";
import { isSystem } from "@/lib/tournament-types";
import { loadGroupSheets } from "@/lib/wam/group-sheets";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ group?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (!(await getTournamentAccess(id))) return {};
  const t = await getTranslations("hall");
  const tournament = await getTournamentMeta(id);
  return { title: buildPageTitle({ page: t("groupSheets"), contexts: tournament ? tournamentContexts(tournament) : [] }) };
}

/** The group sheets of a WAM, one A4 page per group; `?group=` opens with that group alone. */
export default async function GroupSheetsPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { group } = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?next=${encodeURIComponent(`/print/${id}/groups`)}`);
  if (!(await getTournamentAccess(id))) notFound();
  const tournament = await db.tournament.findUniqueOrThrow({ where: { id }, select: { name: true, type: true } });
  if (!isSystem(tournament.type, "WAM")) notFound();
  const sheets = await loadGroupSheets(id);
  if (sheets.length === 0) {
    const t = await getTranslations("tournamentApi");
    return <p className="p-8">{t("wamNoGroupsFound")}</p>;
  }
  const labels = sheets.map((s) => s.label);
  return <GroupSheets tournamentName={tournament.name} sheets={sheets} initial={group && labels.includes(group) ? [group] : labels} />;
}
