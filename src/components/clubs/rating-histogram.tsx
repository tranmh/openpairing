"use client";

import { BarChart, Bar, XAxis, YAxis, Tooltip } from "recharts";
import { MeasuredChart } from "@/components/charts/measured-chart";

export interface HistogramBin {
  from: number;
  label: string;
  count: number;
}

const CHART_HEIGHT = 220;

/** Distribution bar chart for a rating histogram (DWZ or Elo). */
export function RatingHistogram({
  bins,
  color = "#2563eb",
  title,
}: {
  bins: HistogramBin[];
  color?: string;
  title: string;
}) {
  return (
    <div
      className="bg-form-card"
      style={{ margin: 0, display: "flex", flexDirection: "column", minWidth: 0 }}
    >
      <h3 className="bg-h3" style={{ marginBottom: 14 }}>
        {title}
      </h3>
      <MeasuredChart height={CHART_HEIGHT}>
        {(width) => (
          <BarChart width={width} height={CHART_HEIGHT} data={bins}>
            <XAxis dataKey="label" tick={{ fontSize: "0.6875rem" }} interval={0} angle={-30} textAnchor="end" height={50} />
            <YAxis tick={{ fontSize: "0.6875rem" }} allowDecimals={false} width={40} />
            <Tooltip />
            <Bar dataKey="count" fill={color} />
          </BarChart>
        )}
      </MeasuredChart>
    </div>
  );
}
