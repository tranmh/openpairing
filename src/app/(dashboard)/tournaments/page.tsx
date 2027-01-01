import Link from "next/link";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { isOfflineProfile } from "@/lib/offline/profile";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ImportBackupDialog } from "@/components/tournament/import-backup-dialog";
import { TrfImportDialog } from "@/components/tournament/trf-import-dialog";
import { SwiImportDialog } from "@/components/tournament/swi-import-dialog";
import { SwtImportDialog } from "@/components/tournament/swt-import-dialog";
import { ImportUrlDialog } from "@/components/tournament/import-url-dialog";
import { ContentWrapper } from "@/components/nav/content-wrapper";
import { canManageTournaments, isAdminTier } from "@/lib/auth-helpers";
import { DemoDataPanel } from "@/components/offline/demo-data-panel";
import { isOverdueTournament } from "@/lib/public/live-status";
import { buildPageTitle } from "@/lib/metadata/page-title";
import {
  loadTournamentsPage,
  TOURNAMENTS_PAGE_SIZE,
  type TournamentListScope,
} from "@/lib/tournaments/load-tournaments-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("myTournaments") }) };
}

const statusColors: Record<string, string> = {
  // bg/text combos verified ≥4.5:1 (WCAG 2 AA, normal text).
  SETUP: "bg-yellow-200 text-yellow-900",
  IN_PROGRESS: "bg-blue-200 text-blue-900",
  COMPLETED: "bg-green-200 text-green-900",
};

function parsePage(raw: string | string[] | undefined): number {
  if (typeof raw !== "string") return 1;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function parseScope(
  raw: string | string[] | undefined,
): TournamentListScope | undefined {
  if (raw === "all" || raw === "mine" || raw === "playing") return raw;
  return undefined;
}

export default async function TournamentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const t = await getTranslations("tournament");
  const tType = await getTranslations("tournamentType");
  const tc = await getTranslations("common");
  const tNav = await getTranslations("nav");
  const tMe = await getTranslations("me");
  const tp = await getTranslations("pagination");
  const tTestCopy = await getTranslations("testCopy");
  const format = await getFormat();
  const now = new Date();

  const typeLabels: Record<string, string> = {
    SWISS: tType("SWISS"),
    ROUND_ROBIN: tType("ROUND_ROBIN"),
    SWISS_TEAM: tType("SWISS_TEAM"),
    RR_TEAM: tType("RR_TEAM"),
    WAM: tType("WAM"),
    KNOCKOUT: tType("KNOCKOUT"),
    KNOCKOUT_TEAM: tType("KNOCKOUT_TEAM"),
  };

  const statusLabels: Record<string, string> = {
    SETUP: t("statusSetup"),
    IN_PROGRESS: t("statusInProgress"),
    COMPLETED: t("statusCompleted"),
  };

  const role = (session.user as { role?: string }).role;
  const canManage = canManageTournaments(role ?? "");
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const {
    items: tournaments,
    total,
    scope: effectiveScope,
    canSeeAll,
    mineCount,
    playingCount,
    allCount,
  } = await loadTournamentsPage({
    role,
    userId: session.user.id,
    page,
    // The offline version is one laptop: its owner sees every tournament on it.
    scope: parseScope(sp.scope) ?? (isOfflineProfile() && isAdminTier(role ?? "") ? "all" : undefined),
  });
  const totalPages = Math.max(1, Math.ceil(total / TOURNAMENTS_PAGE_SIZE));
  // Pagination must stay inside the active scope; tab switches reset to page 1.
  const pageHref = (p: number) => `/tournaments?scope=${effectiveScope}&page=${p}`;
  const tabs = [
    { scope: "playing", label: t("tabPlaying"), count: playingCount },
    { scope: "mine", label: t("tabLeading"), count: mineCount },
    ...(canSeeAll ? [{ scope: "all", label: t("tabAllTournaments"), count: allCount }] : []),
  ];

  const tabClass = (active: boolean) =>
    `rounded-md px-3 py-1.5 font-medium transition-colors ${
      active
        ? "bg-background text-foreground shadow-sm"
        : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <ContentWrapper>
      {/* Both rows wrap: the five import dialogs + "New tournament" are
          ~700 px wide and widened the page to 876 px on a 375 px phone. */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t("tabMyTournaments")}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <TrfImportDialog />
              <SwiImportDialog />
              <SwtImportDialog />
              <ImportUrlDialog />
              <ImportBackupDialog />
            </>
          )}
          {canManage && (
            <>
              <Link href="/events" className={buttonVariants({ variant: "outline" })}>
                {tNav("events")}
              </Link>
              <Link href="/rating-lists" className={buttonVariants({ variant: "outline" })}>
                {tNav("ratingLists")}
              </Link>
            </>
          )}
          {canManage && (
            <Link href="/tournaments/new">
              <Button>{t("newTournament")}</Button>
            </Link>
          )}
        </div>
      </div>

      <nav
        aria-label={t("tabMyTournaments")}
        className="mb-6 inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border bg-muted p-1 text-sm"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.scope}
            href={`/tournaments?scope=${tab.scope}`}
            aria-current={effectiveScope === tab.scope ? "page" : undefined}
            className={tabClass(effectiveScope === tab.scope)}
          >
            {tab.label} ({tab.count})
          </Link>
        ))}
      </nav>

      {/* Offline binary only (renders nothing hosted): demo data — load on an
          empty list, remove once loaded (docs/plans/offline-single-binary.md, Phase 2c). */}
      <DemoDataPanel isAdmin={isAdminTier(role ?? "")} listEmpty={effectiveScope !== "playing" && total === 0} />

      {total === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <p className="mb-4 text-muted-foreground">
              {effectiveScope === "playing" ? tMe("noTournamentsYet") : t("noTournaments")}
            </p>
            {effectiveScope === "playing" && (
              <Link href="/#tournaments" className={buttonVariants({ variant: "outline" })}>
                {tMe("findTournaments")}
              </Link>
            )}
            {canManage && effectiveScope !== "playing" && (
              <Link href="/tournaments/new">
                <Button>{t("createFirst")}</Button>
              </Link>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {tournaments.map((tournament) => (
              <Link
                key={tournament.id}
                href={
                  effectiveScope === "playing"
                    ? `/public/tournaments/${tournament.publicSlug ?? tournament.id}`
                    : `/tournaments/${tournament.openStage.id}`
                }
              >
                <Card className="cursor-pointer transition-shadow hover:shadow-md">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between">
                      <CardTitle className="text-lg">
                        {tournament.name}
                        {/* A test copy (docs/plans/arbiter-flexibility.md, Phase 6)
                            stays in its owner's list, marked by text. */}
                        {tournament.isTestCopy && (
                          <Badge
                            variant="outline"
                            className="ml-2 align-middle text-xs"
                            title={tTestCopy("badgeTitle")}
                          >
                            {tTestCopy("badge")}
                          </Badge>
                        )}
                      </CardTitle>
                      <Badge className={statusColors[tournament.status]} variant="secondary">
                        {statusLabels[tournament.status]}
                      </Badge>
                    </div>
                    {isOverdueTournament(tournament, now) && (
                      <div>
                        <Badge variant="outline" className="text-xs">
                          {t("overdueBadge")}
                        </Badge>
                      </div>
                    )}
                    <CardDescription>
                      {tournament.isMatch ? tType("MATCH") : typeLabels[tournament.type]}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-1 text-sm text-muted-foreground">
                      <p>{tournament._count.players} {tc("players")}</p>
                      <p>{tournament.rounds} {tc("rounds")}</p>
                      {tournament.location && <p>{tournament.location}</p>}
                      {tournament.dateFrom && (
                        <p>{format.day(tournament.dateFrom)}</p>
                      )}
                      {effectiveScope === "playing" && (
                        <p>{tournament.players.map((p) => p.name).join(", ")}</p>
                      )}
                      <p className="text-xs">{tc("createdBy")} {tournament.createdBy.name}</p>
                      {tournament.collaborators.length > 0 && (
                        <Badge variant="outline" className="mt-1 text-xs">
                          {tournament.collaborators[0].permission === "FULL"
                            ? t("collaboratorFull")
                            : t("collaboratorOperations")}
                        </Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
          {totalPages > 1 && (
            <nav
              aria-label="pagination"
              className="mt-6 flex items-center justify-between text-sm"
            >
              <span className="text-muted-foreground">
                {tp("pageOf", { page, totalPages })} · {tp("results", { total })}
              </span>
              <div className="flex gap-2">
                {page > 1 && (
                  <Link href={pageHref(page - 1)}>
                    <Button variant="outline" size="sm">{tp("previous")}</Button>
                  </Link>
                )}
                {page < totalPages && (
                  <Link href={pageHref(page + 1)}>
                    <Button variant="outline" size="sm">{tp("next")}</Button>
                  </Link>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </ContentWrapper>
  );
}
