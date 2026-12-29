import { getTranslations } from "next-intl/server";
import type { PublicStats, TournamentTimeseriesPoint } from "@/lib/landing/types";
import { AnimatedStatNumber } from "@/components/landing/animated-stat-number";
import { TournamentsSparkline } from "@/components/landing/tournaments-sparkline";

interface LandingStatsProps {
  stats: PublicStats;
  timeseries: TournamentTimeseriesPoint[];
}

/**
 * The dark 4-cell stat strip from the landing design: cream-mono labels on
 * the left of each cell, big number on the right, accent-green subtitle for
 * the "biggest" cell.
 */
export async function LandingStats({ stats, timeseries }: LandingStatsProps) {
  const t = await getTranslations("landing");

  const tiles: Array<{
    label: string;
    value?: string;
    numeric?: number;
    subtitle?: string;
  }> = [
    { label: t("statsTotalTournaments"), numeric: stats.totalTournaments },
    { label: t("statsTotalPlayers"), numeric: stats.totalPlayers },
    { label: t("statsTotalGames"), numeric: stats.totalGames },
  ];
  if (stats.biggest) {
    tiles.push({
      label: t("statsBiggest"),
      value: stats.biggest.name,
      subtitle: t("playerCount", { count: stats.biggest.playerCount }),
    });
  } else if (stats.mostActiveOrganizer) {
    tiles.push({
      label: t("statsMostActiveOrganizer"),
      value: stats.mostActiveOrganizer.name,
      subtitle: String(stats.mostActiveOrganizer.count),
    });
  } else {
    tiles.push({ label: t("statsMostActiveOrganizer"), value: "—" });
  }

  return (
    <>
    <section
      aria-label={t("title")}
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(4, 1fr)",
        background: "var(--bg-dark)",
        color: "var(--bg-inv)",
      }}
      className="landing-stats-strip"
    >
      {tiles.map((tile, i) => {
        const isLast = i === tiles.length - 1;
        return (
          <div
            key={tile.label}
            style={{
              padding: "22px 28px",
              borderRight: i < tiles.length - 1 ? "1px solid var(--bg-dark2)" : "0",
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 14,
            }}
          >
            <div
              style={{
                fontFamily: "var(--bg-mono)",
                fontSize: 10,
                letterSpacing: ".18em",
                textTransform: "uppercase",
                color: "#9a9384",
              }}
            >
              {tile.label}
            </div>
            <div style={{ textAlign: "right", minWidth: 0 }}>
              <div
                style={{
                  fontSize: isLast ? 20 : 38,
                  fontWeight: 600,
                  letterSpacing: "-.02em",
                  lineHeight: 1.1,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: isLast ? 220 : "none",
                }}
                title={tile.value}
              >
                {tile.numeric != null ? (
                  <AnimatedStatNumber value={tile.numeric} />
                ) : (
                  tile.value
                )}
              </div>
              {tile.subtitle && (
                <div
                  style={{
                    fontFamily: "var(--bg-mono)",
                    fontSize: 11,
                    color: "var(--bg-accent-hi)",
                    marginTop: 4,
                  }}
                >
                  {tile.subtitle}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </section>
    <div
      style={{
        background: "var(--bg-dark)",
        borderTop: "1px solid var(--bg-dark2)",
        padding: "8px 28px 12px",
      }}
    >
      <TournamentsSparkline points={timeseries} />
    </div>
    </>
  );
}
