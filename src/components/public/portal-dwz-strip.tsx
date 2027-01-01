"use client";

import { useTranslations } from "next-intl";
import { TrendingUp } from "lucide-react";

interface Props {
  ratingOld: number;
  ratingNew: number;
  delta: number;
  isProvisional: boolean;
  roundsRemaining: number;
}

export function PortalDwzStrip({ ratingOld, ratingNew, delta, isProvisional, roundsRemaining }: Props) {
  const t = useTranslations("portal.dwz");
  const sign = delta > 0 ? "+" : "";
  const color =
    delta > 0
      ? "var(--bg-ok)"
      : delta < 0
        ? "var(--bg-err)"
        : "var(--bg-muted)";

  return (
    <div className="bg-form-card">
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <TrendingUp
          className="h-5 w-5"
          aria-hidden="true"
          style={{ color: "var(--bg-muted)" }}
        />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "0.8125rem", fontWeight: 500 }}>{t("currentRating")}</div>
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: 8,
              marginTop: 4,
            }}
          >
            <span
              className="mono"
              style={{ fontSize: "1.125rem" }}
            >
              {ratingOld} → {ratingNew}
            </span>
            <span
              style={{
                fontSize: "0.9375rem",
                fontWeight: 600,
                color,
              }}
            >
              {sign}
              {delta}
            </span>
          </div>
          {isProvisional && (
            <div
              style={{
                marginTop: 6,
                fontSize: "0.6875rem",
                color: "var(--bg-muted)",
              }}
            >
              {t("provisional", { rounds: roundsRemaining })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
