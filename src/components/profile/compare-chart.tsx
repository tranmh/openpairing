"use client";

import { useLocale, useTranslations } from "next-intl";
import { Legend, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";

const CHART_HEIGHT = 260;

/**
 * Two-player fixed categorical hues, taken in order from the palette already
 * validated for the public pages' cream surface (see percentile-history-card:
 * dataviz six-checks — lightness band, chroma floor, CVD ΔE, normal-vision
 * floor, contrast ≥ 3:1 all PASS; re-validated for this pair). Player A is
 * always green, player B always blue — never repainted. Identity is never
 * color-alone: legend + tooltip carry the names and the table mirrors them.
 */
const COLOR_A = "#2f8f4e";
const COLOR_B = "#4577b8";

export interface CompareChartPoint {
  /** Epoch ms of the observation date (serializable across the RSC boundary). */
  t: number;
  a: number | null;
  b: number | null;
}

interface Props {
  nameA: string;
  nameB: string;
  /** Localized label of the overlaid rating type (e.g. "DWZ", "Elo"). */
  typeLabel: string;
  points: CompareChartPoint[];
}

/** Overlaid rating-history lines for the head-to-head compare page. */
export function CompareChart({ nameA, nameB, typeLabel, points }: Props) {
  const t = useTranslations("playerCompare.chart");
  const locale = useLocale();

  // A single union point is not a development — nothing to plot.
  if (points.length < 2) return null;

  const label = (ms: number) =>
    new Date(ms).toLocaleDateString(locale, { year: "numeric", month: "short" });
  const data = points.map((p) => ({ ...p, label: label(p.t) }));

  return (
    <div
      className="bg-form-card"
      style={{ margin: 0, display: "flex", flexDirection: "column", minWidth: 0 }}
    >
      <h3 className="bg-h3" style={{ marginBottom: 4 }}>
        {t("title", { type: typeLabel })}
      </h3>
      <p style={{ margin: "0 0 12px", color: "var(--bg-muted)", fontSize: 12 }}>
        {t("caption")}
      </p>

      {/* Self-measured width via MeasuredChart — avoids the recharts auto-size
          wrapper that logs a width(-1) warning on its first render. */}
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
              domain={["dataMin - 25", "dataMax + 25"]}
              tick={{ fill: "var(--bg-muted)" }}
              stroke="var(--bg-rule)"
            />
            <Tooltip
              formatter={(value, name) => [
                typeof value === "number" ? String(value) : "—",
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
            <Line
              type="monotone"
              dataKey="a"
              name={nameA}
              stroke={COLOR_A}
              strokeWidth={2}
              dot={{ r: 3, fill: COLOR_A }}
              connectNulls
            />
            <Line
              type="monotone"
              dataKey="b"
              name={nameB}
              stroke={COLOR_B}
              strokeWidth={2}
              dot={{ r: 3, fill: COLOR_B }}
              connectNulls
            />
          </LineChart>
        )}
      </MeasuredChart>

      {/* Text-equivalent of the chart for screen readers / no-JS. */}
      <table
        className="bg-table"
        style={{ marginTop: 12 }}
        aria-label={t("title", { type: typeLabel })}
      >
        <thead>
          <tr>
            <th>{t("period")}</th>
            <th className="right">{nameA}</th>
            <th className="right">{nameB}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((p, i) => (
            <tr key={`${p.t}-${i}`}>
              <td style={{ color: "var(--bg-muted)", fontSize: 12 }}>{p.label}</td>
              <td className="num right">{p.a ?? "—"}</td>
              <td className="num right">{p.b ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
