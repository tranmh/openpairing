import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { ArbiterStatsPayload } from "./types";

interface ArbiterStatsProps {
  stats: ArbiterStatsPayload;
}

/**
 * Board Grid stats strip — five-column tile row sitting on the cream
 * surface with hairline dividers, matching the design's ArbiterProfile
 * stats bar. Numbers are rendered tabular for alignment.
 */
export function ArbiterStats({ stats }: ArbiterStatsProps) {
  const t = useTranslations("arbiterProfile.stats");
  const format = useFormat();
  const tiles: { label: string; value: number }[] = [
    { label: t("tournamentsHosted"), value: stats.tournamentsHosted },
    { label: t("totalPlayers"), value: stats.totalPlayers },
    { label: t("totalGames"), value: stats.totalGames },
    { label: t("federationsCovered"), value: stats.federationsCovered },
    { label: t("yearsActive"), value: stats.yearsActive },
  ];
  return (
    <section
      aria-label="stats"
      data-testid="arbiter-stats"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
        background: "var(--bg-surface)",
        marginTop: 18,
        borderTop: "1px solid var(--bg-rule)",
        borderBottom: "1px solid var(--bg-rule)",
      }}
    >
      {tiles.map((tile, i) => (
        <div
          key={tile.label}
          style={{
            padding: "18px 24px",
            borderRight:
              i < tiles.length - 1 ? "1px solid var(--bg-rule)" : "0",
          }}
        >
          <div
            style={{
              fontSize: "0.625rem",
              color: "var(--bg-muted)",
              letterSpacing: ".14em",
              textTransform: "uppercase",
              marginBottom: 6,
            }}
          >
            {tile.label}
          </div>
          <div
            style={{
              fontSize: "1.75rem",
              fontWeight: 600,
              letterSpacing: "-.02em",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {format.number(tile.value)}
          </div>
        </div>
      ))}
    </section>
  );
}
