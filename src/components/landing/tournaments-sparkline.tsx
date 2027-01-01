"use client";

import { Area, AreaChart } from "recharts";
import { useTranslations } from "next-intl";
import { MeasuredChart } from "@/components/charts/measured-chart";
import type { TournamentTimeseriesPoint } from "@/lib/landing/types";

const SPARKLINE_HEIGHT = 64;

/**
 * Compact full-width sparkline of tournaments created per month over the
 * trailing 12 months. No axes, grid, or tooltip — it's a glanceable trend
 * band under the stat strip. Not animated: the
 * curve is there at once and whole, also in a screenshot.
 */
export function TournamentsSparkline({
  points,
}: {
  points: TournamentTimeseriesPoint[];
}) {
  const t = useTranslations("landing");

  return (
    <div role="img" aria-label={t("tournamentsPerMonth")} style={{ width: "100%" }}>
      <div
        aria-hidden="true"
        style={{
          fontSize: "0.625rem",
          letterSpacing: ".18em",
          textTransform: "uppercase",
          color: "#9a9384",
          marginBottom: 4,
        }}
      >
        {t("tournamentsPerMonthCaption")}
      </div>
      <MeasuredChart height={SPARKLINE_HEIGHT} className="min-w-0">
        {(width) => (
          <AreaChart
            width={width}
            height={SPARKLINE_HEIGHT}
            data={points}
            margin={{ top: 4, right: 0, left: 0, bottom: 0 }}
          >
            <Area
              dataKey="count"
              type="monotone"
              stroke="var(--bg-accent)"
              fill="var(--bg-accent-lo)"
              strokeWidth={2}
              isAnimationActive={false}
            />
          </AreaChart>
        )}
      </MeasuredChart>
    </div>
  );
}
