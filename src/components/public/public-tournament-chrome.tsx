import { TimeControlText } from "@/components/match-format/time-control-text";
import { hasHallPlan } from "@/lib/hall/public-hall";
import Link from "next/link";
import { getTranslations, getLocale } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { GroupLink } from "@/components/wam/group-link";
import { Tag } from "@/components/board-grid/tag";
import { isLeagueDivisionType, isTeamTournament } from "@/lib/tournament-types";
import { fideFlavor } from "@/lib/public/fide-flavor";
import { dashboardSubpathForPublicTab } from "@/lib/url/public-url";
import { db } from "@/lib/db";
import { imageFilePath } from "@/lib/images/service";
import { getPublicTabs, type PublicTabKey } from "@/lib/public/public-tabs";
import { isGroupKnockout } from "@/lib/wam/game-form";
import { loadPlannedRounds } from "@/lib/load-planned-rounds";
import { hasKnockoutBracket } from "@/lib/stages/public-surface";
import {
  loadPublicSiblingFlags,
  publicSiblingPaths,
  siblingBase,
} from "@/lib/event/siblings";
import { EventSiblingStrip } from "@/components/event/event-sibling-strip";
import type { TournamentType } from "@/generated/prisma/client";

interface ChromeProps {
  basePath: string;
  activeTab: ChromeTab;
  tournament: {
    id: string;
    name: string;
    type: TournamentType;
    /** A 1-against-1 match (type KNOCKOUT): its own name, its match in place of the bracket. */
    isMatch?: boolean;
    status: string;
    /** Played right now (`src/lib/public/live-status.ts`; set by `loadChromeData`). */
    live?: boolean;
    location: string | null;
    dateFrom: Date | null;
    dateTo: Date | null;
    rounds: number;
    timeControl: string | null;
    timeControlType: string;
    matchSections?: string | null;
    encounterSections?: string | null;
    roundPhases?: string | null;
    registrationOpen: boolean;
    federation: string | null;
    ratedFide: boolean;
    ratedNational?: boolean;
    fideRatingType: string;
    chess960?: boolean;
    /** Description bodies — drive whether the Beschreibung tab is shown. */
    descriptionDe?: string | null;
    descriptionEn?: string | null;
    /** External-URL banner fallback when no banner image was uploaded. */
    heroImageUrl?: string | null;
    /** The offline binary: a checked-out division's season fact (team leagues, Phase 6 review m1). */
    remoteLeagueSeason?: boolean | null;
    /** WAM groups that play a knockout have trees instead of the crosstable. */
    wamGameForm?: string | null;
  };
  /** The paired round being played (1-indexed), else the last completed one. */
  currentRound?: number;
  /** Count of rounds with final results — shown as the "rounds played" meta
   *  field so it never collides with the active round on the pairings tab. */
  roundsPlayed?: number;
  /** Event breadcrumb info if the tournament belongs to an event.  */
  event?: {
    name: string;
    slug: string;
    /** PUBLISHED tournaments of the event (incl. the current one). The
     *  type / registration flag decide which sub-pages a pill may keep. */
    siblings?: {
      id: string;
      name: string;
      publicSlug: string | null;
      type: string;
      registrationOpen: boolean;
    }[];
    currentTournamentId: string;
    /** The event is a league season (Phase 6): its team tournaments are divisions with league tabs. */
    leagueSeason?: boolean;
  } | null;
  /** Owner edit shortcut — undefined for anon viewers / non-owners. */
  editHref?: string;
  /** Total player count for the meta row. */
  playerCount?: number;
  /** Shows the Games tab once any broadcast game exists (loadChromeData). */
  hasBroadcastGames?: boolean;
}

export type ChromeTab = PublicTabKey;

/**
 * Single source of truth for the Board Grid public-tournament chrome:
 * the dark hero band (status pill, meta strip, breadcrumb) + the tabs row.
 * Branches on tournament type (and a knockout stage) to surface the bracket tab and to omit Register
 * when registration is closed.
 */
export async function PublicTournamentChrome({
  basePath,
  activeTab,
  tournament,
  currentRound,
  roundsPlayed,
  event,
  editHref,
  playerCount,
  hasBroadcastGames = false,
}: ChromeProps) {
  const t = await getTranslations("publicNav");
  const tStatus = await getTranslations("tournament");
  const tMatch = await getTranslations("matchFormat");
  const tType = await getTranslations("tournamentType");
  const tNav = await getTranslations("nav");
  const tc = await getTranslations("common");
  const tCount = await getTranslations("count");
  const tTimeControl = await getTranslations("timeControlType");
  const tT = await getTranslations("tournament");
  const tLanding = await getTranslations("landing");
  const t960 = await getTranslations("chess960");
  const format = await getFormat();

  const isTeam = isTeamTournament(tournament.type);

  // Banner image (uploaded) + whether a public photo gallery exists. Queried
  // here so every public tab gets a consistent hero/tab without threading
  // props through ~10 page call sites. Uploaded banner wins over heroImageUrl.
  const bannerImage = await db.tournamentImage.findFirst({
    where: { tournamentId: tournament.id, kind: "BANNER", status: "APPROVED" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const hasPhotos =
    (await db.tournamentImage.count({
      where: { tournamentId: tournament.id, kind: "GALLERY", status: "APPROVED" },
    })) > 0;
  const bannerUrl = bannerImage
    ? imageFilePath(tournament.id, bannerImage.id, "full")
    : tournament.heroImageUrl ?? null;

  const statusKey =
    tournament.status === "IN_PROGRESS"
      ? "live"
      : tournament.status === "SETUP"
      ? "warn"
      : "muted";
  const statusLabel =
    tournament.status === "IN_PROGRESS"
      ? tournament.live
        ? tLanding("liveNow")
        : tStatus("statusInProgress")
      : tournament.status === "SETUP"
      ? tStatus("statusSetup")
      : tStatus("statusCompleted");

  const dateRange = format.dayRange(tournament.dateFrom, tournament.dateTo);

  const systemLabel = tType(tournament.isMatch ? "MATCH" : (tournament.type as TournamentType));

  // Beschreibung is the tournament's prose description; show it (first) only
  // when a body exists in the active locale (or the other as fallback). It is
  // an in-page sub-view of the standings landing (?view=description).
  const locale = await getLocale();
  const descPrimary =
    locale === "de" ? tournament.descriptionDe : tournament.descriptionEn;
  const descFallback =
    locale === "de" ? tournament.descriptionEn : tournament.descriptionDe;
  const hasDescription = !!(
    (descPrimary && descPrimary.trim()) ||
    (descFallback && descFallback.trim())
  );

  // Tab set is decided by the shared builder (also used for the event
  // sibling pills, so a pill never targets a tab the sibling hides).
  // A pipeline with a knockout stage (a Swiss → KO pipeline, or a conversion to
  // knockout mid-event, docs/plans/arbiter-flexibility.md Phase 3) keeps stage 0's
  // type; its bracket is still a tab.
  const hasKnockoutStage = await hasKnockoutBracket(tournament);
  // Team leagues (Phase 6): a division of a league season gets its league tabs.
  // The offline binary: a checked-out division outside any event keeps the fact itself (review m1, `inLeagueSeason`).
  const leagueDivision = (event?.leagueSeason === true || tournament.remoteLeagueSeason === true) && isLeagueDivisionType(tournament.type);
  const tabs: { key: ChromeTab; label: string; href: string }[] = getPublicTabs({
    type: tournament.type,
    registrationOpen: tournament.registrationOpen,
    hasBroadcastGames,
    hasPhotos,
    hasHallPlan: await hasHallPlan(tournament.id),
    ...(tournament.ratedNational ? { ratedNational: true } : {}),
    hasDescription,
    hasKnockoutStage,
    groupKnockout: isGroupKnockout(tournament),
    ...(leagueDivision ? { leagueDivision } : {}),
  }).map((tab) => ({
    key: tab.key,
    label: tournament.isMatch && tab.key === "bracket" ? tMatch("title") : t(tab.key),
    href: `${basePath}${tab.suffix}`,
  }));

  // Event sibling pills keep the current sub-page when the sibling has it.
  const eventSiblings = event?.siblings ?? [];
  const siblingFlags =
    eventSiblings.length > 1
      ? await loadPublicSiblingFlags(eventSiblings.map((s) => s.id))
      : null;
  const stripSiblings = eventSiblings.map((sib) => ({
    id: sib.id,
    name: sib.name,
    base: siblingBase("public", sib),
    paths: publicSiblingPaths(sib, siblingFlags?.get(sib.id), event?.leagueSeason === true && isLeagueDivisionType(sib.type)),
  }));

  const fieldLine = [
    ...(playerCount == null ? [] : [tCount("players", { count: playerCount })]),
    tCount("rounds", { count: (tournament.status === "SETUP" ? (await loadPlannedRounds(tournament.id))?.rounds : undefined) ?? tournament.rounds }),
  ].join(" · ");

  return (
    <>
      {event && (
        <EventSiblingStrip
          eventName={event.name}
          eventHref={`/public/events/${event.slug}`}
          eventLinkTitle={t("eventBreadcrumb")}
          siblings={stripSiblings}
          currentId={event.currentTournamentId}
          currentBase={[basePath, `/public/tournaments/${tournament.id}`]}
          contained
        />
      )}
      <div
        // A banner is drawn under a scrim and the text block gets an opaque
        // dark plate (globals.css, .bg-hero.has-banner), so the text
        // contrast never depends on the image.
        className={bannerUrl ? "bg-hero has-banner" : "bg-hero"}
        style={
          bannerUrl
            ? ({ "--bg-hero-banner": `url("${bannerUrl}")` } as React.CSSProperties)
            : undefined
        }
      >
        <div className="mx-auto max-w-6xl">
          <div className="bg-hero-plate">
            <div className="crumbs">
              {tc("type")} / {systemLabel}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 14,
                flexWrap: "wrap",
                marginTop: 8,
              }}
            >
              <h1 style={{ flex: 1, minWidth: "min(320px, 100%)", fontSize: "2.125rem", margin: 0 }}>
                {tournament.name}
              </h1>
              {tournament.status === "IN_PROGRESS" ? (
                <span
                  data-testid="status-hint"
                  title={tStatus("statusInProgressHint")}
                  aria-label={`${statusLabel} — ${tStatus("statusInProgressHint")}`}
                  style={{ display: "inline-flex", cursor: "help" }}
                >
                  <Tag variant={statusKey} dot={tournament.live === true}>
                    {statusLabel}
                  </Tag>
                </span>
              ) : (
                <Tag variant={statusKey}>
                  {statusLabel}
                </Tag>
              )}
              {tournament.ratedFide && (
                <span data-testid="fide-rated-badge">
                  <Tag variant="muted">
                    {tT("fideRatedBadge", { fideType: fideFlavor(tournament) })}
                  </Tag>
                </span>
              )}
              {tournament.chess960 && (
                <span data-testid="chess960-badge">
                  <Tag variant="muted">{t960("badge")}</Tag>
                </span>
              )}
              {editHref && (
                <Link
                  // Land on the dashboard twin of the tab the viewer is on —
                  // jumping to the overview loses their place.
                  href={`${editHref}${dashboardSubpathForPublicTab(activeTab)}`}
                  className="bg-btn ghost on-dark sm"
                >
                  {tNav("editTournament")}
                </Link>
              )}
            </div>
            <div className="bg-meta dark" style={{ marginTop: 18 }}>
              <div>
                <span className="l">{tc("type")}</span>
                {systemLabel}
              </div>
              {tournament.location && (
                <div>
                  <span className="l">{tStatus("location")}</span>
                  {tournament.location}
                </div>
              )}
              {dateRange && (
                <div>
                  <span className="l">{tc("date")}</span>
                  {dateRange}
                </div>
              )}
              <div>
                <span className="l">{tc("rounds")}</span>
                {fieldLine}
              </div>
              {tournament.timeControl && (
                <div>
                  <span className="l">{tStatus("timeControl")}</span>
                  <TimeControlText tournament={tournament}>{tournament.timeControl} · {tTimeControl(tournament.timeControlType)}</TimeControlText>
                </div>
              )}
              {tournament.federation && (
                <div>
                  <span className="l">{tc("federation")}</span>
                  {tournament.federation}
                </div>
              )}
              {tournament.status === "IN_PROGRESS" && currentRound != null && currentRound > (roundsPlayed ?? 0) && (
                <div>
                  <span className="l">{tStatus("pairedRoundLabel")}</span>
                  {currentRound}
                </div>
              )}
              {roundsPlayed !== undefined && roundsPlayed > 0 && (
                <div>
                  <span className="l">{tStatus("roundsPlayedLabel")}</span>
                  {tStatus("roundsPlayedValue", {
                    played: Math.min(roundsPlayed, tournament.rounds),
                    total: tournament.rounds,
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      <div
        className="bg-tabs print:hidden"
        role="tablist"
        data-testid="public-nav"
      >
        <div
          className="mx-auto max-w-6xl"
          style={{ display: "flex", gap: 0, width: "100%" }}
        >
          {tabs.map((tab) => (
            <GroupLink
              key={tab.key}
              href={tab.href}
              className={`t ${tab.key === activeTab ? "on" : ""}`}
              role="tab"
              aria-selected={tab.key === activeTab}
              aria-current={tab.key === activeTab ? "page" : undefined}
            >
              {tab.label}
            </GroupLink>
          ))}
        </div>
      </div>
    </>
  );
}
