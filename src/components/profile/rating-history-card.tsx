"use client";

import { useTranslations, useLocale } from "next-intl";
import { LineChart, Line, XAxis, YAxis, Tooltip, ReferenceLine } from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";
import { formatDwzWithIndex } from "@/lib/dwz/format";
import type { RatingHistoryPoint } from "@/lib/dwz/rating-history-series";
import type { RatingListType } from "@/generated/prisma/client";

const CHART_HEIGHT = 200;

// Per-type card title. DWZ also gets the "rating - index" formatting; FIDE
// types show a plain rating.
const TITLE_KEY: Record<
  Exclude<RatingListType, "NATIONAL">,
  "titleDwz" | "titleFideStandard" | "titleFideRapid" | "titleFideBlitz"
> = {
  DWZ: "titleDwz",
  FIDE_STANDARD: "titleFideStandard",
  FIDE_RAPID: "titleFideRapid",
  FIDE_BLITZ: "titleFideBlitz",
};

interface Props {
  ratingType: Exclude<RatingListType, "NATIONAL">;
  series: RatingHistoryPoint[];
}

export function RatingHistoryCard({ ratingType, series }: Props) {
  const t = useTranslations("playerProfile.ratingHistory");
  const locale = useLocale();

  // A single point is not a "progression" — nothing to plot. The parent already
  // skips empty series, but guard here too.
  if (series.length < 2) return null;

  const isDwz = ratingType === "DWZ";

  const labelOf = (p: RatingHistoryPoint) =>
    p.validityPeriod ??
    p.observedAt.toLocaleDateString(locale, { year: "numeric", month: "short" });

  const data = series.map((p) => ({
    label: labelOf(p),
    rating: p.rating,
    // Pre-format the DWZ display value ("1900 - 65") for the tooltip.
    display: isDwz ? formatDwzWithIndex(p.rating, p.dwzIndex) : String(p.rating),
    delta: p.delta,
  }));

  const start = series[0].start;
  const last = series[series.length - 1];
  const finalDelta = last.cumulativeDelta;
  const sign = finalDelta > 0 ? "+" : "";
  const trendColor =
    finalDelta > 0
      ? "var(--bg-ok)"
      : finalDelta < 0
        ? "var(--bg-err)"
        : "var(--bg-muted)";

  return (
    <div
      className="bg-form-card"
      style={{ margin: 0, display: "flex", flexDirection: "column", minWidth: 0 }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 4,
          flexWrap: "wrap",
        }}
      >
        <h3 className="bg-h3">{t(TITLE_KEY[ratingType])}</h3>
        <span
          className="mono"
          style={{ fontSize: 12, color: trendColor, fontFamily: "var(--bg-mono)" }}
        >
          {start} → {last.rating} ({sign}
          {finalDelta})
        </span>
      </div>
      <p style={{ margin: "0 0 12px", color: "var(--bg-muted)", fontSize: 12 }}>
        {t("caption")}
      </p>

      {/* Self-measured width via MeasuredChart — avoids the recharts auto-size
          wrapper that logs a width(-1) height(-1) warning on its first render. */}
      <MeasuredChart height={CHART_HEIGHT}>
        {(width) => (
          <LineChart
            width={width}
            height={CHART_HEIGHT}
            data={data}
            margin={{ top: 8, right: 12, left: 0, bottom: 16 }}
          >
            <XAxis
              dataKey="label"
              fontSize={10}
              tickMargin={6}
              tick={{ fill: "var(--bg-muted)" }}
              stroke="var(--bg-rule)"
            />
            <YAxis
              fontSize={10}
              domain={["dataMin - 25", "dataMax + 25"]}
              tick={{ fill: "var(--bg-muted)" }}
              stroke="var(--bg-rule)"
            />
            <Tooltip
              formatter={(_value, _name, item) => [
                item?.payload?.display ?? String(_value),
                t("rating"),
              ]}
              labelFormatter={(label) => String(label)}
              contentStyle={{
                background: "var(--bg-surface)",
                border: "1px solid var(--bg-rule2)",
                borderRadius: 0,
                fontFamily: "var(--bg-mono)",
                fontSize: 11,
              }}
            />
            <ReferenceLine
              y={start}
              stroke="var(--bg-rule2)"
              strokeDasharray="3 3"
              label={{
                value: t("start"),
                fontSize: 10,
                position: "right",
                fill: "var(--bg-muted)",
              }}
            />
            <Line
              type="monotone"
              dataKey="rating"
              stroke="var(--bg-accent)"
              strokeWidth={2}
              dot={{ r: 3, fill: "var(--bg-accent)" }}
            />
          </LineChart>
        )}
      </MeasuredChart>

      {/* Text-equivalent of the chart for screen readers / no-JS: the same
          points as a compact table. */}
      <table
        className="bg-table"
        style={{ marginTop: 12 }}
        aria-label={t(TITLE_KEY[ratingType])}
      >
        <thead>
          <tr>
            <th>{t("period")}</th>
            <th className="right">{t("rating")}</th>
            <th className="right">{t("delta")}</th>
          </tr>
        </thead>
        <tbody>
          {series.map((p, i) => (
            <tr key={`${labelOf(p)}-${i}`}>
              <td style={{ color: "var(--bg-muted)", fontSize: 12 }}>
                {labelOf(p)}
                {/* DSB recomputed this evaluation index after first publishing
                    it — the row already shows the corrected rating. */}
                {p.correctedAt && (
                  <span
                    className="bg-tag muted"
                    style={{ marginLeft: 8 }}
                    title={t("correctedHint", {
                      date: p.correctedAt.toLocaleDateString(locale),
                    })}
                  >
                    {t("corrected")}
                  </span>
                )}
              </td>
              <td className="num right">{data[i].display}</td>
              <td
                className="num right"
                style={{
                  color:
                    p.delta > 0
                      ? "var(--bg-ok)"
                      : p.delta < 0
                        ? "var(--bg-err)"
                        : "var(--bg-muted)",
                }}
              >
                {p.delta > 0 ? "+" : ""}
                {p.delta}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
