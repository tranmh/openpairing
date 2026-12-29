import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { Hero } from "@/components/board-grid/hero";
import { HeroArt } from "@/components/board-grid/hero-art";
import { RoundChips } from "@/components/board-grid/round-chips";

/**
 * Picks the best featured tournament:
 *   1. IN_PROGRESS with most players (most "live" feel)
 *   2. nearest upcoming SETUP with registrationOpen
 *   3. most recent COMPLETED
 */
async function pickFeatured() {
  const live = await db.tournament.findFirst({
    where: { status: "IN_PROGRESS" },
    orderBy: { players: { _count: "desc" } },
    select: featuredSelect(),
  });
  if (live) return live;

  const upcoming = await db.tournament.findFirst({
    where: { status: "SETUP", registrationOpen: true },
    orderBy: { dateFrom: "asc" },
    select: featuredSelect(),
  });
  if (upcoming) return upcoming;

  return db.tournament.findFirst({
    where: { status: "COMPLETED" },
    orderBy: { updatedAt: "desc" },
    select: featuredSelect(),
  });
}

function featuredSelect() {
  return {
    id: true,
    name: true,
    type: true,
    status: true,
    location: true,
    dateFrom: true,
    dateTo: true,
    rounds: true,
    publicSlug: true,
    organizer: true,
    _count: { select: { players: true } },
    roundsList: {
      where: { status: "COMPLETED" as const },
      select: { id: true },
    },
  };
}

export async function LandingHero({ totalTournaments: _totalTournaments }: { totalTournaments: number }) {
  const t = await getTranslations("landing");
  const tType = await getTranslations("tournamentType");
  const tStatus = await getTranslations("tournament");
  const featured = await pickFeatured();

  if (!featured) {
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

  const slug = featured.publicSlug ?? featured.id;
  const playedRounds = featured.roundsList.length;
  const isLive = featured.status === "IN_PROGRESS";
  const dateRange = formatRange(featured.dateFrom, featured.dateTo);
  const statusLabel = isLive
    ? tStatus("statusInProgress")
    : featured.status === "SETUP"
    ? tStatus("statusSetup")
    : tStatus("statusCompleted");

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
            {t("liveNow")}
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
            {statusLabel}
          </span>
        )
      }
      title={featured.name}
      meta={
        <>
          <div>
            <span className="l">{t("heroMetaSystem")}</span>
            {tType(featured.type as "SWISS")}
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
          {isLive && (
            <div>
              <span className="l">{t("heroMetaPhase")}</span>
              {t("roundOf", { current: playedRounds, total: featured.rounds })}
            </div>
          )}
        </>
      }
      actions={
        <>
          {isLive && featured.rounds > 0 && (
            <div style={{ marginRight: 18, marginBottom: 4 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: "var(--bg-mono)",
                  fontSize: 11,
                  color: "#a8a191",
                  letterSpacing: ".08em",
                  textTransform: "uppercase",
                  marginBottom: 8,
                  maxWidth: 340,
                  width: "100%",
                }}
              >
                <span>{t("heroMetaRounds")}</span>
                <span>
                  {playedRounds} / {featured.rounds}
                </span>
              </div>
              <RoundChips total={featured.rounds} played={playedRounds} current={playedRounds + 1} />
            </div>
          )}
          <Link href={`/public/tournaments/${slug}`} className="bg-btn acc lg">
            {t("viewTournament")} →
          </Link>
          <Link
            href={`/public/tournaments/${slug}/pairings`}
            className="bg-btn ghost on-dark lg"
          >
            {t("viewPairings")}
          </Link>
        </>
      }
      rightSlot={<HeroArt />}
    />
  );
}

function formatRange(from: Date | null, to: Date | null): string {
  if (!from) return "";
  const fmt = (d: Date) => d.toLocaleDateString();
  if (!to || fmt(from) === fmt(to)) return fmt(from);
  return `${fmt(from)} – ${fmt(to)}`;
}
