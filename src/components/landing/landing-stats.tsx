import { getTranslations } from "next-intl/server";
import type { PublicStats, TournamentTimeseriesPoint } from "@/lib/landing/types";
import { getFormat } from "@/i18n/get-format";
import { TournamentsSparkline } from "@/components/landing/tournaments-sparkline";

interface LandingStatsProps {
  stats: PublicStats;
  timeseries: TournamentTimeseriesPoint[];
}

/**
 * The numbers are in the HTML with their final value (no counting up).
 * The dark 4-cell stat strip from the landing design: cream-mono labels on
 * the left of each cell, big number on the right, accent-green subtitle for
 * the "biggest" cell.
 */
export async function LandingStats({ stats, timeseries }: LandingStatsProps) {
  const t = await getTranslations("landing");
  const format = await getFormat();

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
                fontSize: "0.625rem",
                letterSpacing: ".18em",
                textTransform: "uppercase",
                color: "#9a9384",
              }}
            >
              {tile.label}
            </div>
            <div style={{ textAlign: "right", minWidth: 0, flexShrink: tile.numeric != null ? 0 : 1 }}>
              <div
                style={{
                  fontSize: isLast ? 17 : "clamp(26px, 2.8vw, 38px)",
                  fontWeight: 600,
                  letterSpacing: "-.02em",
                  lineHeight: 1.1,
                  overflowWrap: "anywhere",
                  maxWidth: isLast ? 260 : "none",
                }}
                title={tile.value}
              >
                {tile.numeric != null ? format.number(tile.numeric) : tile.value}
              </div>
              {tile.subtitle && (
                <div
                  style={{
                    fontSize: "0.6875rem",
                    color: "var(--bg-accent-on-dark)",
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
