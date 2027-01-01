"use client";

import { Bar, BarChart, Legend, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslations } from "next-intl";
import { MeasuredChart } from "@/components/charts/measured-chart";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

const CHART_HEIGHT = 200;

/**
 * Admin → System, "Offline version": installations that said hello and sync
 * operations per day (the last 90 days, oldest left). A picture of the table
 * below it, which carries the numbers (the chart is `role="img"`).
 */
export function OfflineStatsChart({ points }: { points: { day: string; hello: number; sync: number }[] }) {
  const t = useTranslations("offlineStats");
  const reduced = useReducedMotion();
  return (
    <div role="img" aria-label={t("chartLabel")} className="min-w-0" data-testid="offline-stats-chart">
      <MeasuredChart height={CHART_HEIGHT} className="min-w-0">
        {(width) => (
          <BarChart width={width} height={CHART_HEIGHT} data={points} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <XAxis dataKey="day" tick={{ fontSize: "0.625rem" }} minTickGap={24} />
            <YAxis tick={{ fontSize: "0.625rem" }} allowDecimals={false} width={32} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
            <Bar dataKey="hello" name={t("kind.hello")} fill="#2563eb" isAnimationActive={!reduced} />
            <Bar dataKey="sync" name={t("syncOperations")} fill="#b45309" isAnimationActive={!reduced} />
          </BarChart>
        )}
      </MeasuredChart>
    </div>
  );
}
