"use client";

import { useTranslations, useLocale } from "next-intl";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";
import type { CareerDwzPoint } from "@/lib/profile/career-dwz";

const CHART_HEIGHT = 200;

interface Props {
  series: CareerDwzPoint[];
}

export function CareerDwzCard({ series }: Props) {
  const t = useTranslations("playerProfile.career");
  const locale = useLocale();

  if (series.length < 2) return null;

  const data = series.map((p) => ({
    name: p.tournamentName,
    rating: p.ratingNew,
    delta: p.delta,
    cumulative: p.cumulativeDelta,
    date: p.tournamentDate
      ? new Date(p.tournamentDate).toLocaleDateString(locale, {
          year: "numeric",
          month: "short",
        })
      : "—",
  }));

  const finalDelta = series[series.length - 1].cumulativeDelta;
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
          marginBottom: 14,
          flexWrap: "wrap",
        }}
      >
        <h3 className="bg-h3">{t("title")}</h3>
        <span
          className="mono"
          style={{ fontSize: 12, color: trendColor, fontFamily: "var(--bg-mono)" }}
        >
          {series[0].careerStart} → {series[series.length - 1].ratingNew} ({sign}
          {finalDelta})
        </span>
      </div>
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
              dataKey="date"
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
              formatter={(value, name) => {
                if (name === "rating") return [String(value), t("rating")];
                return [String(value), String(name)];
              }}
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
              y={series[0].careerStart}
              stroke="var(--bg-rule2)"
              strokeDasharray="3 3"
              label={{
                value: t("careerStart"),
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
    </div>
  );
}
