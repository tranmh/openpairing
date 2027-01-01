"use client";

import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";
import {
  FAN_BANDS,
  MAP_PERCENTILES,
  toFanChartData,
  type CohortPercentileRow,
  type MapPercentile,
} from "@/lib/rankings/percentile-map";
import type { RankingType } from "@/lib/rankings/ranking-types";

const CHART_HEIGHT = 380;

/**
 * Fan chart: x = age, y = rating, with 6 shaded percentile bands (p5…p95) and
 * an emphasized p50 median line. Because the bands are ordinal MAGNITUDE
 * (distance from the median), they use a single-hue sequential ramp — light at
 * the tails, dark toward the median — NOT the categorical palette. The ramp
 * (blue 300/400/550/700) was validated with the dataviz six-checks script in
 * `--ordinal --mode light` against the public pages' cream surface #f5f1e6
 * (these pages are light-only): lightness monotone, visible step gaps, single
 * hue, lightest step 2.22:1 vs surface — all PASS. Identity is never
 * color-alone: legend names each band's percentile range, the tooltip lists all
 * seven values, and the table below mirrors the chart.
 */
const BAND_FILL = [
  "#6da7ec", // band0  p5–p10   (outer, lightest)
  "#3987e5", // band1  p10–p25  (middle)
  "#1c5cab", // band2  p25–p50  (inner, darkest fill)
  "#1c5cab", // band3  p50–p75  (inner, darkest fill)
  "#3987e5", // band4  p75–p90  (middle)
  "#6da7ec", // band5  p90–p95  (outer, lightest)
] as const;
const MEDIAN_COLOR = "#0d366b";

interface Props {
  rows: CohortPercentileRow[];
  type: RankingType;
}

export function PercentileMapChart({ rows, type }: Props) {
  const t = useTranslations("percentileMap");
  const tRankings = useTranslations("rankings");
  const format = useFormat();

  const data = toFanChartData(rows);
  const num = (v: number) => format.number(v);
  const bandName = (low: MapPercentile, high: MapPercentile) =>
    t("bandLabel", { low, high });
  const typeLabel = tRankings(`type_${type}`);

  return (
    <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      <MeasuredChart height={CHART_HEIGHT}>
        {(width) => (
          <ComposedChart
            width={width}
            height={CHART_HEIGHT}
            data={data}
            margin={{ top: 8, right: 16, left: 8, bottom: 20 }}
          >
            <CartesianGrid stroke="var(--bg-rule)" strokeDasharray="2 3" />
            <XAxis
              dataKey="age"
              type="number"
              domain={["dataMin", "dataMax"]}
              fontSize={10}
              tickMargin={6}
              tick={{ fill: "var(--bg-muted)" }}
              stroke="var(--bg-rule)"
              label={{
                value: t("xAxisAge"),
                position: "insideBottom",
                offset: -10,
                fill: "var(--bg-muted)",
                fontSize: "0.6875rem",
              }}
            />
            <YAxis
              fontSize={10}
              domain={["auto", "auto"]}
              tick={{ fill: "var(--bg-muted)" }}
              stroke="var(--bg-rule)"
              width={44}
              label={{
                value: t("yAxisRating"),
                angle: -90,
                position: "insideLeft",
                fill: "var(--bg-muted)",
                fontSize: "0.6875rem",
                style: { textAnchor: "middle" },
              }}
            />
            <Tooltip content={<FanTooltip typeLabel={typeLabel} num={num} t={t} />} />
            <Legend
              wrapperStyle={{ fontSize: "0.6875rem" }}
              formatter={(value) => (
                <span style={{ color: "var(--bg-ink2)" }}>{String(value)}</span>
              )}
            />
            {FAN_BANDS.map(([low, high], i) => (
              <Area
                key={`band${i}`}
                dataKey={`band${i}`}
                name={bandName(low, high)}
                stroke="none"
                fill={BAND_FILL[i]}
                fillOpacity={1}
                isAnimationActive={false}
                activeDot={false}
              />
            ))}
            <Line
              type="monotone"
              dataKey="p50"
              name={t("median")}
              stroke={MEDIAN_COLOR}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        )}
      </MeasuredChart>

      {/* Text-equivalent of the chart for screen readers / no-JS. */}
      <table className="bg-table" style={{ marginTop: 12 }} aria-label={t("tableTitle")}>
        <thead>
          <tr>
            <th className="right">{t("colAge")}</th>
            <th className="right">{t("colBirthYear")}</th>
            <th className="right">{t("colCohortSize")}</th>
            {MAP_PERCENTILES.map((p) => (
              <th
                key={p}
                scope="col"
                className="right"
                style={p === 50 ? { fontWeight: 700 } : undefined}
              >
                {t("colPercentile", { n: p })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.birthYear}>
              <td className="num right">{num(row.age)}</td>
              <td className="num right">{row.birthYear}</td>
              <td className="num right">{num(row.cohortSize)}</td>
              {MAP_PERCENTILES.map((p) => (
                <td
                  key={p}
                  className="num right"
                  style={p === 50 ? { fontWeight: 700 } : undefined}
                >
                  {num(row.values[p])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Custom tooltip: the default one would print each band's raw [low, high] array.
 * Instead read the hovered cohort off the payload and list age, birth year,
 * cohort size, and all seven percentile values cleanly.
 */
function FanTooltip({
  active,
  payload,
  typeLabel,
  num,
  t,
}: {
  active?: boolean;
  payload?: Array<{ payload: Record<string, number> }>;
  typeLabel: string;
  num: (v: number) => string;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--bg-rule2)",
        borderRadius: 0,
        fontSize: "0.6875rem",
        padding: "6px 8px",
      }}
    >
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        {t("tooltipHeader", {
          age: num(p.age),
          birthYear: p.birthYear,
          type: typeLabel,
        })}
      </div>
      <div style={{ color: "var(--bg-muted)", marginBottom: 4 }}>
        {t("colCohortSize")}: {num(p.cohortSize)}
      </div>
      {MAP_PERCENTILES.map((pct) => (
        <div
          key={pct}
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
            fontWeight: pct === 50 ? 700 : 400,
          }}
        >
          <span>{t("colPercentile", { n: pct })}</span>
          <span>{num(p[`p${pct}`])}</span>
        </div>
      ))}
    </div>
  );
}
