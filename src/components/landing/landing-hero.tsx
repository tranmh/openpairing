import { ALL_STAGES_COMPLETED, LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { getFormat } from "@/i18n/get-format";
import { loadLiveTournamentIds } from "@/lib/public/load-live";
import { todayAsStoredDay } from "@/lib/public/live-status";
import { Hero } from "@/components/board-grid/hero";
import { HeroArt } from "@/components/board-grid/hero-art";
import { RoundChips } from "@/components/board-grid/round-chips";

/**
 * Picks the featured tournament:
 *   1. the live one (`live-status.ts`) with the most players
 *   2. the next one to start
 *   3. the one finished last
 *   4. a running one that is not live (a club championship over months), so a
 *      site with nothing else does not look empty
 * Published tournaments only: a draft is the arbiter's (or a club's) own.
 */
async function pickFeatured(now: Date) {
  const liveIds = await loadLiveTournamentIds(undefined, now);
  if (liveIds.size > 0) {
    const live = await db.tournament.findFirst({
      where: { ...LISTED_TOURNAMENT_WHERE, id: { in: [...liveIds] } },
      orderBy: { players: { _count: "desc" } },
      select: featuredSelect(),
    });
    if (live) return { tournament: live, kind: "live" as const };
  }

  const upcoming = await db.tournament.findFirst({
    where: { ...LISTED_TOURNAMENT_WHERE, status: "SETUP", dateFrom: { gte: todayAsStoredDay(now) } },
    orderBy: { dateFrom: "asc" },
    select: featuredSelect(),
  });
  if (upcoming) return { tournament: upcoming, kind: "upcoming" as const };

  const finished = await db.tournament.findFirst({
    where: { ...LISTED_TOURNAMENT_WHERE, ...ALL_STAGES_COMPLETED },
    orderBy: [{ dateTo: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    select: featuredSelect(),
  });
  if (finished) return { tournament: finished, kind: "finished" as const };

  const running = await db.tournament.findFirst({
    where: { ...LISTED_TOURNAMENT_WHERE, status: "IN_PROGRESS" },
    orderBy: { updatedAt: "desc" },
    select: featuredSelect(),
  });
  return running && { tournament: running, kind: "running" as const };
}

function featuredSelect() {
  return {
    id: true,
    name: true,
    type: true,
    isMatch: true,
    status: true,
    location: true,
    dateFrom: true,
    dateTo: true,
    rounds: true,
    publicSlug: true,
    organizer: true,
    _count: { select: { players: true } },
    roundsList: {
      where: { status: { not: "PENDING" as const } },
      orderBy: { roundNumber: "asc" as const },
      select: { roundNumber: true, status: true },
    },
  };
}

export async function LandingHero({ totalTournaments: _totalTournaments }: { totalTournaments: number }) {
  const t = await getTranslations("landing");
  const tType = await getTranslations("tournamentType");
  const tStatus = await getTranslations("tournament");
  const format = await getFormat();
  const picked = await pickFeatured(new Date());

  if (!picked) {
    return (
      <Hero
        kicker={
          <span
            className="kicker"
            style={{ background: "var(--bg-accent)", color: "var(--bg-inv)", padding: "5px 12px" }}
          >
            {t("organizeNextTitle")}
          </span>
        }
        title={t("beTheFirstTitle")}
        titleLevel={2}
        meta={
          <div>
            <span className="l">&nbsp;</span>
            <span style={{ color: "var(--bg-inv)", opacity: 0.85, maxWidth: 540, display: "inline-block" }}>
              {t("beTheFirstDescription")}
            </span>
          </div>
        }
        actions={
          <Link href="/tournaments/new" className="bg-btn acc lg">
            {t("organizeNextCta")} →
          </Link>
        }
      />
    );
  }

  const { tournament: featured, kind } = picked;
  const slug = featured.publicSlug ?? featured.id;
  const completedRounds = featured.roundsList.filter((r) => r.status === "COMPLETED").length;
  // The first paired round still being played; a round robin pairs all at once.
  const pairedRound = featured.roundsList.find((r) => r.status !== "COMPLETED")?.roundNumber;
  const isLive = kind === "live";
  const isRunning = isLive || kind === "running";
  const dateRange = format.dayRange(featured.dateFrom, featured.dateTo);
  const kickerLabel = {
    live: t("liveNow"),
    upcoming: t("heroUpcoming"),
    finished: t("heroFinished"),
    running: tStatus("statusInProgress"),
  }[kind];

  return (
    <Hero
      kicker={
        isLive ? (
          <span
            className="kicker"
            style={{
              background: "var(--bg-live)",
              color: "var(--bg-inv)",
              padding: "5px 12px",
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                background: "var(--bg-inv)",
                borderRadius: "50%",
                animation: "bgPulse 1.4s ease-in-out infinite",
              }}
            />
            {kickerLabel}
          </span>
        ) : (
          <span
            className="kicker"
            style={{
              background: "var(--bg-bg2)",
              color: "var(--bg-ink2)",
              padding: "5px 12px",
            }}
          >
            {kickerLabel}
          </span>
        )
      }
      title={featured.name}
      titleLevel={2}
      meta={
        <>
          <div>
            <span className="l">{t("heroMetaSystem")}</span>
            {tType(featured.isMatch ? "MATCH" : (featured.type as "SWISS"))}
          </div>
          {featured.location && (
            <div>
              <span className="l">{t("heroMetaLocation")}</span>
              {featured.location}
            </div>
          )}
          <div>
            <span className="l">{t("heroMetaPlayers")}</span>
            {featured._count.players}
          </div>
          {dateRange && (
            <div>
              <span className="l">{t("heroMetaDate")}</span>
              {dateRange}
            </div>
          )}
          {isRunning && pairedRound !== undefined && (
            <div>
              <span className="l">{t("heroMetaPhase")}</span>
              {t("roundPaired", { round: pairedRound })}
            </div>
          )}
        </>
      }
      actions={
        <>
          {isRunning && featured.rounds > 0 && (
            <div style={{ marginRight: 18, marginBottom: 4 }}>
              <div
                style={{
                  fontSize: "0.6875rem",
                  color: "#a8a191",
                  letterSpacing: ".08em",
                  textTransform: "uppercase",
                  marginBottom: 8,
                  maxWidth: 340,
                  width: "100%",
                }}
              >
                {t("roundsCompleted", { done: completedRounds, total: featured.rounds })}
              </div>
              <RoundChips total={featured.rounds} played={completedRounds} current={isLive ? pairedRound : undefined} />
            </div>
          )}
          <Link href={`/public/tournaments/${slug}`} className="bg-btn acc lg">
            {t("viewTournament")} →
          </Link>
          {featured.roundsList.length > 0 && (
            <Link
              href={`/public/tournaments/${slug}/pairings`}
              className="bg-btn ghost on-dark lg"
            >
              {t("viewPairings")}
            </Link>
          )}
        </>
      }
      rightSlot={<HeroArt />}
    />
  );
}
