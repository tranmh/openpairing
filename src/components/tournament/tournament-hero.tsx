import { loadMainOf } from "@/lib/follow-up/links";
import { TimeControlText } from "@/components/match-format/time-control-text";
import Link from "next/link";
import { Eye } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PublicViewLink } from "@/components/tournament/public-view-link";
import { StatusBar, type StatusKind } from "@/components/board-grid";
import { isTeamTournament } from "@/lib/tournament-types";
import { TournamentNav } from "@/components/nav/tournament-nav";
import { DashboardEventStrip } from "@/components/event/dashboard-event-strip";
import { getTournamentAccess } from "@/lib/tournament-access";
import { db } from "@/lib/db";
import { loadPlannedRounds } from "@/lib/load-planned-rounds";

interface TournamentHeroProps {
  id: string;
  name: string;
  type: string;
  status: StatusKind;
  publicSlug?: string | null;
  /** Currently active / completed round (1-indexed). */
  currentRound?: number;
  /** Total rounds configured. */
  totalRounds?: number;
  /** Active player count. */
  playerCount?: number;
  /** Active team count, when applicable. */
  teamCount?: number;
  /** Time-control type label (e.g. STANDARD, RAPID). */
  timeControlType?: string;
  /** Federation code (e.g. GER, INT). */
  federation?: string | null;
  /** Optional extra action(s) rendered next to the status badge. */
  rightActions?: React.ReactNode;
  /** Tab strip flags — wired to TournamentNav so the tabs render under the hero. */
  registrationOpen?: boolean;
  checkInEnabled?: boolean;
  /**
   * Optional explicit override; when omitted the hero re-derives it from
   * the current session via the request-cached `getTournamentAccess`. Pages
   * don't need to thread permission state through — the layout already
   * gated access.
   */
  canAccessConfig?: boolean;
  /**
   * Optional explicit override for read-only mode (foreign arbiter viewing
   * someone else's tournament); re-derived like `canAccessConfig` when
   * omitted. Shows a read-only pill and hides operational tabs.
   */
  readOnly?: boolean;
}

/**
 * Board Grid "TournShell" hero — shared chrome above the tournament tabs for
 * every arbiter screen under `/tournaments/[id]/...`. Breadcrumb + name +
 * status pill + a stat line (system / round / players / mode).
 *
 * Renders via the same `.bg-hero` primitive used on the public landing page.
 */
export async function TournamentHero({
  id,
  name,
  type,
  status,
  publicSlug,
  currentRound,
  totalRounds,
  playerCount,
  teamCount,
  timeControlType,
  federation,
  rightActions,
  registrationOpen = false,
  checkInEnabled = false,
  canAccessConfig,
  readOnly,
}: TournamentHeroProps) {
  // If the caller doesn't pass `canAccessConfig`/`readOnly`, re-derive them
  // via the request-cached access helper (one auth + one PK lookup shared
  // with the layout and the page). Mirrors the gate the layout used to
  // compute before the redesign moved the tabs into the hero.
  let resolvedCanAccessConfig = canAccessConfig;
  let resolvedReadOnly = readOnly;
  if (resolvedCanAccessConfig === undefined || resolvedReadOnly === undefined) {
    const access = await getTournamentAccess(id);
    // No access (the layout redirects first): fail closed on both, like the pages.
    resolvedCanAccessConfig ??= access?.canAccessConfig ?? false;
    resolvedReadOnly ??= access?.readOnly ?? true;
  }
  // One indexed PK lookup — keeps the badge and the event strip correct on
  // all 14 hero call sites without threading a prop through every page.
  const variantRow = await db.tournament.findUnique({
    where: { id },
    select: { isMatch: true, matchSections: true, encounterSections: true, type: true, roundPhases: true, rounds: true, chess960: true, heroImageUrl: true, eventId: true, onlinePlay: true, entryFeeAmount: true, _count: { select: { registrations: { where: { status: "WAITLISTED" } } } } },
  });

  // Uploaded banner (wins over external heroImageUrl) for the hero background.
  const bannerImage = await db.tournamentImage.findFirst({
    where: { tournamentId: id, kind: "BANNER", status: "APPROVED" },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const bannerUrl = bannerImage
    ? `/api/tournaments/${id}/images/${bannerImage.id}/file?variant=full`
    : variantRow?.heroImageUrl ?? null;

  const mainOf = await loadMainOf(id);

  const t = await getTranslations("tournament");
  const tType = await getTranslations("tournamentType");
  const tNav = await getTranslations("nav");
  const tCommon = await getTranslations("common");
  const tPlayer = await getTranslations("player");
  const tTeam = await getTranslations("team");
  const t960 = await getTranslations("chess960");
  const tTimeControl = await getTranslations("timeControlType");

  // Before the start the field decides how many rounds there will be.
  if (status === "SETUP") totalRounds = (await loadPlannedRounds(id))?.rounds ?? totalRounds;

  const publicHref = `/public/tournaments/${publicSlug ?? id}`;
  const isTeam = isTeamTournament(type);

  return (
    <>
    {variantRow?.eventId && (
      <DashboardEventStrip eventId={variantRow.eventId} tournamentId={mainOf?.mainId ?? id} />
    )}
    <div
      // A banner is drawn under a scrim and the text block gets an opaque
      // dark plate (globals.css, .bg-hero.has-banner), so the text contrast
      // never depends on the image.
      className={bannerUrl ? "bg-hero has-banner" : "bg-hero"}
      style={
        {
          padding: "32px 32px 22px",
          ...(bannerUrl ? { "--bg-hero-banner": `url("${bannerUrl}")` } : {}),
        } as React.CSSProperties
      }
    >
      <div className="bg-hero-plate">
        <div className="crumbs">
          <Link href="/tournaments">{tNav("tournaments")}</Link>
          {" / "}
          <span>{tType(variantRow?.isMatch ? "MATCH" : type)}</span>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: 16,
            flexWrap: "wrap",
            marginTop: 6,
          }}
        >
          <h1 style={{ flex: 1, minWidth: "min(320px, 100%)", margin: 0, fontSize: "2.125rem" }}>{mainOf?.main.name ?? name}</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <StatusBar status={status} />
            {resolvedReadOnly && (
              <span
                className="bg-meta dark"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "3px 10px",
                  borderRadius: 999,
                  border: "1px solid #6a6557",
                  color: "var(--bg-soft-on-dark)",
                  fontSize: "0.75rem",
                }}
              >
                <Eye className="size-3.5" aria-hidden="true" />
                {t("readOnlyBadge")}
              </span>
            )}
            <PublicViewLink basePath={publicHref} label={tNav("viewPublic")} />
            {rightActions}
          </div>
        </div>
        <div
          className="bg-meta dark"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 22,
            marginTop: 18,
            fontSize: "0.75rem",
          }}
        >
          <span>
            <span style={{ color: "var(--bg-dim-on-dark)" }}>{t("tournamentType")}:</span>{" "}
            <span style={{ color: "var(--bg-soft-on-dark)" }}>
              {tType(variantRow?.isMatch ? "MATCH" : type)}
              {variantRow?.chess960 ? ` \u00b7 ${t960("badge")}` : ""}
            </span>
          </span>
          {typeof currentRound === "number" && typeof totalRounds === "number" && (
            <span>
              <span style={{ color: "var(--bg-dim-on-dark)" }}>{tCommon("round")}:</span>{" "}
              <span style={{ color: "var(--bg-soft-on-dark)" }}>
                {currentRound} {tCommon("of")} {totalRounds}
              </span>
            </span>
          )}
          {isTeam && typeof teamCount === "number" && (
            <span>
              <span style={{ color: "var(--bg-dim-on-dark)" }}>{tTeam("teams")}:</span>{" "}
              <span style={{ color: "var(--bg-soft-on-dark)" }}>{teamCount}</span>
            </span>
          )}
          {typeof playerCount === "number" && (
            <span>
              <span style={{ color: "var(--bg-dim-on-dark)" }}>{tPlayer("players")}:</span>{" "}
              <span style={{ color: "var(--bg-soft-on-dark)" }}>{playerCount}</span>
            </span>
          )}
          {timeControlType && (
            <span>
              <span style={{ color: "var(--bg-dim-on-dark)" }}>{t("timeControlType")}:</span>{" "}
              <span style={{ color: "var(--bg-soft-on-dark)" }}><TimeControlText tournament={variantRow ?? {}}>{tTimeControl(timeControlType)}</TimeControlText></span>
              {federation ? (
                <>
                  {" "}<span style={{ color: "#6a6557" }}>·</span>{" "}
                  <span style={{ color: "var(--bg-soft-on-dark)" }}>{federation}</span>
                </>
              ) : null}
            </span>
          )}
        </div>
      </div>
    </div>
    <TournamentNav
      tournamentId={id}
      tournamentType={type}
      registrationOpen={registrationOpen || (variantRow?._count?.registrations ?? 0) > 0}
      entryFees={variantRow?.entryFeeAmount != null}
      checkInEnabled={checkInEnabled}
      canAccessConfig={resolvedCanAccessConfig}
      readOnly={resolvedReadOnly}
      onlinePlay={variantRow?.onlinePlay ?? false}
    />
    </>
  );
}
