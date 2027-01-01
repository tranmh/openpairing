import { ALL_STAGES_COMPLETED, LISTED_TOURNAMENT_WHERE } from "@/lib/main-tournament/where";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { getFormat } from "@/i18n/get-format";
import { Navbar } from "@/components/nav/navbar";
import { PageHeader } from "@/components/board-grid";
import { buildPageTitle } from "@/lib/metadata/page-title";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const { year: yearStr } = await params;
  const year = parseInt(yearStr, 10);
  const t = await getTranslations("pageTitle");
  return {
    title: buildPageTitle({
      page: t("archiveYear", { year: Number.isFinite(year) ? year : yearStr }),
    }),
  };
}

export default async function ArchiveYearPage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const { year: yearStr } = await params;
  const year = parseInt(yearStr, 10);
  if (isNaN(year) || year < 2000 || year > new Date().getFullYear()) {
    notFound();
  }

  const t = await getTranslations("landing");
  const tType = await getTranslations("tournamentType");
  const format = await getFormat();

  const startOfYear = new Date(year, 0, 1);
  const endOfYear = new Date(year + 1, 0, 1);

  const tournaments = await db.tournament.findMany({
    where: {
      ...ALL_STAGES_COMPLETED,
      // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) or a draft is never archived.
      ...LISTED_TOURNAMENT_WHERE,
      dateFrom: { gte: startOfYear, lt: endOfYear },
    },
    include: { _count: { select: { players: true } } },
    orderBy: { dateFrom: "desc" },
  });

  const typeLabels: Record<string, string> = {
    SWISS: tType("SWISS"),
    ROUND_ROBIN: tType("ROUND_ROBIN"),
    SWISS_TEAM: tType("SWISS_TEAM"),
    RR_TEAM: tType("RR_TEAM"),
    WAM: tType("WAM"),
    KNOCKOUT: tType("KNOCKOUT"),
    KNOCKOUT_TEAM: tType("KNOCKOUT_TEAM"),
  };

  // Find available years for navigation
  const earliest = await db.tournament.findFirst({
    where: { ...ALL_STAGES_COMPLETED, ...LISTED_TOURNAMENT_WHERE },
    orderBy: { dateFrom: "asc" },
    select: { dateFrom: true },
  });

  const currentYear = new Date().getFullYear();
  const years: number[] = [];
  if (earliest?.dateFrom) {
    const startYear = earliest.dateFrom.getFullYear();
    for (let y = currentYear - 1; y >= startYear; y--) {
      years.push(y);
    }
  }

  return (
    <div className="bg">
      <Navbar />
      <PageHeader
        title={t("archiveYear", { year })}
        actions={
          <Link href="/archive" className="bg-btn ghost" style={{ textDecoration: "none" }}>
            ← {t("backToHome")}
          </Link>
        }
      />

      {years.length > 0 && (
        <div
          style={{
            padding: "20px 32px 8px",
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          {years.map((y) => (
            <Link
              key={y}
              href={`/archive/${y}`}
              className={`bg-chip${y === year ? " on" : ""}`}
              style={{ textDecoration: "none" }}
            >
              {y}
            </Link>
          ))}
        </div>
      )}

      <div style={{ padding: "12px 32px 48px" }}>
        {tournaments.length === 0 ? (
          <div className="bg-empty">
            <h3>{t("noArchivedTournaments")}</h3>
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
              gap: 14,
            }}
          >
            {tournaments.map((tournament) => (
              <Link
                key={tournament.id}
                href={`/public/tournaments/${tournament.publicSlug || tournament.id}`}
                className="bg-panel done"
                style={{ textDecoration: "none", color: "inherit" }}
              >
                <div className="bg-panel-pad">
                  <span
                    style={{
                      fontSize: "0.625rem",
                      letterSpacing: ".12em",
                      textTransform: "uppercase",
                      color: "var(--bg-accent)",
                      display: "block",
                      marginBottom: 8,
                    }}
                  >
                    {tournament.isMatch ? tType("MATCH") : typeLabels[tournament.type]}
                  </span>
                  <h3
                    style={{
                      margin: "0 0 12px",
                      fontSize: "0.9375rem",
                      fontWeight: 600,
                      lineHeight: 1.3,
                    }}
                  >
                    {tournament.name}
                  </h3>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "8px 14px",
                      fontSize: "0.6875rem",
                      color: "var(--bg-ink2)",
                    }}
                  >
                    <div>{t("playerCount", { count: tournament._count.players })}</div>
                    <div>{t("rounds", { count: tournament.rounds })}</div>
                    {tournament.location && <div>{tournament.location}</div>}
                    {tournament.dateFrom && (
                      <div>{format.dayRange(tournament.dateFrom, tournament.dateTo)}</div>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
