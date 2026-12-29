"use client";

import { useTranslations } from "next-intl";
import type {
  RatingBandStats,
  OverallColorBalance,
  OpponentStat,
} from "@/lib/profile/lifetime-stats";

interface Props {
  bands: RatingBandStats[];
  colorBalance: OverallColorBalance;
  topOpponents: OpponentStat[];
}

export function LifetimeStatsCard({ bands, colorBalance, topOpponents }: Props) {
  const t = useTranslations("playerProfile.lifetime");

  if (bands.length === 0 && topOpponents.length === 0 && colorBalance.totalGames === 0) {
    return null;
  }

  return (
    <div
      className="bg-form-card"
      style={{ margin: 0, display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}
    >
      <h3 className="bg-h3">{t("title")}</h3>

      {bands.length > 0 && (
        <div>
          <div
            style={{
              fontFamily: "var(--bg-mono)",
              fontSize: 10,
              color: "var(--bg-muted)",
              letterSpacing: ".14em",
              textTransform: "uppercase",
              marginBottom: 8,
            }}
          >
            {t("byRatingBand")}
          </div>
          <table className="bg-table" style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th>{t("opponentBand")}</th>
                <th className="right">{t("games")}</th>
                <th className="right">W / D / L</th>
                <th className="right">{t("winRate")}</th>
              </tr>
            </thead>
            <tbody>
              {bands.map((b) => (
                <tr key={b.label}>
                  <td>{b.label}</td>
                  <td className="num right">{b.total}</td>
                  <td className="num right">
                    {b.wins} / {b.draws} / {b.losses}
                  </td>
                  <td className="num right">{(b.winRate * 100).toFixed(0)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {colorBalance.totalGames > 0 && (
        <div>
          <div
            style={{
              fontFamily: "var(--bg-mono)",
              fontSize: 10,
              color: "var(--bg-muted)",
              letterSpacing: ".14em",
              textTransform: "uppercase",
              marginBottom: 8,
            }}
          >
            {t("colorBalance")}
          </div>
          <div
            style={{
              display: "flex",
              height: 24,
              overflow: "hidden",
              border: "1px solid var(--bg-rule2)",
              fontFamily: "var(--bg-mono)",
              fontSize: 11,
            }}
          >
            <div
              style={{
                width: `${colorBalance.whiteShare * 100}%`,
                background: "var(--bg-light)",
                color: "var(--bg-ink)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {colorBalance.whiteCount}
            </div>
            <div
              style={{
                width: `${(1 - colorBalance.whiteShare) * 100}%`,
                background: "var(--bg-dark)",
                color: "var(--bg-inv)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {colorBalance.blackCount}
            </div>
          </div>
          <p
            style={{
              marginTop: 6,
              fontFamily: "var(--bg-mono)",
              fontSize: 11,
              color: "var(--bg-muted)",
            }}
          >
            {t("colorBalanceCaption", {
              whitePct: Math.round(colorBalance.whiteShare * 100),
              blackPct: Math.round((1 - colorBalance.whiteShare) * 100),
            })}
          </p>
        </div>
      )}

      {topOpponents.length > 0 && (
        <div>
          <div
            style={{
              fontFamily: "var(--bg-mono)",
              fontSize: 10,
              color: "var(--bg-muted)",
              letterSpacing: ".14em",
              textTransform: "uppercase",
              marginBottom: 8,
            }}
          >
            {t("frequentOpponents")}
          </div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {topOpponents.map((o) => (
              <li key={o.name} className="bg-stat-row">
                <span>{o.name}</span>
                <span className="mono" style={{ fontFamily: "var(--bg-mono)", fontSize: 12 }}>
                  {o.count} · {o.wins}/{o.draws}/{o.losses}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
