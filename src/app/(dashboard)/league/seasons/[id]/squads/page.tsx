import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { auth } from "@/lib/auth";
import { checkOwnership } from "@/lib/auth-helpers";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { SquadEditor } from "@/components/league/squads/squad-editor";
import { isLeagueSeason } from "@/lib/league/season";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("squads");
  const event = await db.event.findUnique({ where: { id }, select: { name: true } });
  return { title: buildPageTitle({ page: t("title"), contexts: event ? [event.name] : [] }) };
}

/**
 * The squad lists of a league season (docs/plans/team-leagues.md, Phase 4):
 * the season's owner or the admin tier (the same rule as the event's edit
 * page and `requireEventAccess` of the squad routes). Hosted only — the
 * league layout answers 404 in the offline profile.
 */
export default async function SeasonSquadsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const role = (session.user as { role?: string }).role ?? "";
  const event = await db.event.findUnique({ where: { id }, select: { id: true, name: true, kind: true, createdById: true, seasonLabel: true } });
  if (!event || !isLeagueSeason(event)) notFound();
  if (!checkOwnership(role, session.user.id, event.createdById)) redirect("/events");
  const t = await getTranslations("squads");

  return (
    <ContentWrapper>
      <div className="mb-6 space-y-1">
        <Link href={`/events/${event.id}/edit`} className="text-sm hover:underline">
          ← {event.name}
        </Link>
        <h1 className="text-2xl font-bold">
          {t("title")}
          {event.seasonLabel ? ` · ${event.seasonLabel}` : ""}
        </h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <SquadEditor seasonId={event.id} />
    </ContentWrapper>
  );
}
