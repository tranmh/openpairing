"use client";

import { useLocale, useTranslations } from "next-intl";
import { Legend, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";
import {
  PERCENTILE_SERIES_TYPES,
  hasPercentileTrend,
  mergePercentileSeries,
  type PercentileSeriesByType,
  type PercentileSeriesType,
} from "@/lib/rankings/percentile-series";

const CHART_HEIGHT = 220;

/**
 * ONE chart for all four rating types — unlike absolute ratings (incomparable
 * scales), percentiles share 0–100, so four lines on one axis beat four cards.
 *
 * Fixed categorical hue order (never cycled; a filtered series keeps its hue).
 * Palette validated with the dataviz six-checks script against the public
 * pages' cream surface #f5f1e6 (light-only): lightness band, chroma floor,
 * CVD ΔE ≥ 12 on adjacent pairs, contrast ≥ 3:1 — all PASS. Identity is never
 * color-alone: legend + tooltip name the series, and the table mirrors them.
 */
const SERIES_COLOR: Record<PercentileSeriesType, string> = {
  DWZ: "#2f8f4e",
  FIDE_STANDARD: "#4577b8",
  FIDE_RAPID: "#c9661c",
  FIDE_BLITZ: "#9a5fb5",
};

const SERIES_LABEL_KEY = {
  DWZ: "seriesDwz",
  FIDE_STANDARD: "seriesFideStandard",
  FIDE_RAPID: "seriesFideRapid",
  FIDE_BLITZ: "seriesFideBlitz",
} as const;

interface Props {
  series: PercentileSeriesByType;
  /** The Jahrgang the percentiles compare against (chart caption). */
  birthYear: number | null;
}

export function PercentileHistoryCard({ series, birthYear }: Props) {
  const t = useTranslations("playerProfile.percentileHistory");
  const locale = useLocale();

  // A single point per series is not a development — nothing to plot yet.
  if (!hasPercentileTrend(series)) return null;

  const activeTypes = PERCENTILE_SERIES_TYPES.filter(
    (type) => series[type].length > 0,
  );
  const merged = mergePercentileSeries(series);
  const label = (d: Date) =>
    d.toLocaleDateString(locale, { year: "numeric", month: "short" });
  const data = merged.map((p) => ({ ...p, label: label(p.observedAt) }));
  const seriesName = (type: PercentileSeriesType) => t(SERIES_LABEL_KEY[type]);
  const formatPct = (v: number) => `${v.toLocaleString(locale)} %`;

  return (
    <div
      className="bg-form-card"
      style={{ margin: 0, display: "flex", flexDirection: "column", minWidth: 0 }}
    >
      <h3 className="bg-h3" style={{ marginBottom: 4 }}>
        {t("title")}
      </h3>
      <p style={{ margin: "0 0 12px", color: "var(--bg-muted)", fontSize: 12 }}>
        {birthYear !== null ? t("caption", { birthYear }) : t("captionNoYear")}
      </p>

      <MeasuredChart height={CHART_HEIGHT}>
        {(width) => (
          <LineChart
            width={width}
            height={CHART_HEIGHT}
            data={data}
            margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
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
              domain={[0, 100]}
              tickFormatter={(v) => `${v}`}
              tick={{ fill: "var(--bg-muted)" }}
              stroke="var(--bg-rule)"
              width={34}
            />
            <Tooltip
              formatter={(value, name) => [
                typeof value === "number" ? formatPct(value) : String(value),
                String(name),
              ]}
              labelFormatter={(l) => String(l)}
              contentStyle={{
                background: "var(--bg-surface)",
                border: "1px solid var(--bg-rule2)",
                borderRadius: 0,
                fontFamily: "var(--bg-mono)",
                fontSize: 11,
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: 11 }}
              formatter={(value) => (
                <span style={{ color: "var(--bg-ink2)" }}>{String(value)}</span>
              )}
            />
            {activeTypes.map((type) => (
              <Line
                key={type}
                type="monotone"
                dataKey={type}
                name={seriesName(type)}
                stroke={SERIES_COLOR[type]}
                strokeWidth={2}
                dot={{ r: 3, fill: SERIES_COLOR[type] }}
                connectNulls
              />
            ))}
          </LineChart>
        )}
      </MeasuredChart>

      {/* Text-equivalent of the chart for screen readers / no-JS. */}
      <table
        className="bg-table"
        style={{ marginTop: 12 }}
        aria-label={t("title")}
      >
        <thead>
          <tr>
            <th>{t("period")}</th>
            {activeTypes.map((type) => (
              <th key={type} className="right">
                {seriesName(type)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((p, i) => (
            <tr key={`${p.label}-${i}`}>
              <td style={{ color: "var(--bg-muted)", fontSize: 12 }}>
                {p.label}
              </td>
              {activeTypes.map((type) => (
                <td key={type} className="num right">
                  {p[type] !== undefined ? formatPct(p[type]!) : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
