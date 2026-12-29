import Link from "next/link";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getTranslations } from "next-intl/server";
import { Navbar } from "@/components/nav/navbar";
import { PageHeader } from "@/components/board-grid";
import { buildPageTitle } from "@/lib/metadata/page-title";
import { REAL_TOURNAMENT } from "@/lib/test-copy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("pageTitle");
  return { title: buildPageTitle({ page: t("archive") }) };
}

export default async function ArchivePage() {
  const t = await getTranslations("landing");
  const tType = await getTranslations("tournamentType");

  const now = new Date();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

  const tournaments = await db.tournament.findMany({
    where: {
      status: "COMPLETED",
      // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is never archived.
      ...REAL_TOURNAMENT,
      updatedAt: { lt: ninetyDaysAgo, gte: oneYearAgo },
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

  // Find available year archives
  const earliest = await db.tournament.findFirst({
    where: { status: "COMPLETED", ...REAL_TOURNAMENT },
    orderBy: { dateFrom: "asc" },
    select: { dateFrom: true },
  });

  const currentYear = now.getFullYear();
  const years: number[] = [];
  if (earliest?.dateFrom) {
    const startYear = earliest.dateFrom.getFullYear();
    for (let y = currentYear - 1; y >= startYear; y--) {
      years.push(y);
    }
  }

  return (
    <div className="bg">
      <Navbar variant="public" />
      <PageHeader
        title={t("archiveTitle")}
        actions={
          <Link href="/" className="bg-btn ghost" style={{ textDecoration: "none" }}>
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
          {years.map((year) => (
            <Link key={year} href={`/archive/${year}`} className="bg-chip" style={{ textDecoration: "none" }}>
              {year}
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
                      fontFamily: "var(--bg-mono)",
                      fontSize: 10,
                      letterSpacing: ".12em",
                      textTransform: "uppercase",
                      color: "var(--bg-accent)",
                      display: "block",
                      marginBottom: 8,
                    }}
                  >
                    {typeLabels[tournament.type]}
                  </span>
                  <h3
                    style={{
                      margin: "0 0 12px",
                      fontSize: 15,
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
                      fontFamily: "var(--bg-mono)",
                      fontSize: 11,
                      color: "var(--bg-ink2)",
                    }}
                  >
                    <div>{t("playerCount", { count: tournament._count.players })}</div>
                    <div>{t("rounds", { count: tournament.rounds })}</div>
                    {tournament.location && <div>{tournament.location}</div>}
                    {tournament.dateFrom && (
                      <div>
                        {new Date(tournament.dateFrom).toLocaleDateString()}
                        {tournament.dateTo && (
                          <> – {new Date(tournament.dateTo).toLocaleDateString()}</>
                        )}
                      </div>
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
