"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useTranslations } from "next-intl";
import { MeasuredChart } from "@/components/charts/measured-chart";

const CHART_HEIGHT = 288; // h-72

export interface RatingChartPoint {
  round: number;
  rating: number | null;
  delta: number | null;
  opponentName?: string;
  opponentRating?: number;
}

/**
 * Line chart of a player's unofficial rating over the tournament rounds.
 * Works for either the DWZ or the FIDE Elo series — pass the pre-computed
 * points, the starting rating (for the reference line) and the series `label`
 * ("DWZ" / "Elo") shown in the tooltip.
 *
 * Renders only after at least one evaluable game; until then shows an empty
 * placeholder. Bye / forfeit rounds appear as flat segments.
 */
export function RatingHistoryChart({
  points,
  startingRating,
  label,
}: {
  points: RatingChartPoint[];
  startingRating: number;
  label: string;
}) {
  const t = useTranslations("player");

  const hasAnyDataPoint = points.some((p) => p.rating !== null);

  if (!hasAnyDataPoint) {
    return (
      <div className="rounded-md border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
        {t("dwzHistoryEmpty")}
      </div>
    );
  }

  return (
    <MeasuredChart height={CHART_HEIGHT} className="min-w-0">
      {(width) => (
        <LineChart
          width={width}
          height={CHART_HEIGHT}
          data={points}
          margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
        >
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="round"
            tickFormatter={(v) => `${t("round")} ${v}`}
            tick={{ fontSize: "0.75rem" }}
          />
          <YAxis
            domain={["dataMin - 10", "dataMax + 10"]}
            tick={{ fontSize: "0.75rem" }}
            width={48}
            allowDecimals={false}
          />
          {startingRating > 0 && (
            <ReferenceLine
              y={startingRating}
              stroke="var(--muted-foreground)"
              strokeDasharray="4 2"
            />
          )}
          <Tooltip content={<HistoryTooltip label={label} />} />
          <Line
            type="monotone"
            dataKey="rating"
            stroke="var(--primary)"
            strokeWidth={2}
            dot={{ r: 3, fill: "var(--primary)" }}
            activeDot={{ r: 5 }}
            connectNulls
          />
        </LineChart>
      )}
    </MeasuredChart>
  );
}

interface TooltipPayloadEntry {
  payload?: RatingChartPoint;
}

function HistoryTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  const t = useTranslations("player");
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const p = payload[0].payload;
  return (
    <div className="rounded-md border bg-popover p-2 text-xs shadow-md">
      <div className="font-medium">
        {t("round")} {p.round}
      </div>
      {p.opponentName && (
        <div>
          {t("opponent")}: {p.opponentName}
          {p.opponentRating ? ` (${p.opponentRating})` : ""}
        </div>
      )}
      {p.rating !== null && (
        <div>
          {label}: <span className="font-semibold">{p.rating}</span>
          {p.delta !== null && p.delta !== 0 && (
            <span
              className={
                p.delta > 0
                  ? "ml-1 text-emerald-800 dark:text-emerald-400"
                  : "ml-1 text-rose-800 dark:text-rose-400"
              }
            >
              ({p.delta > 0 ? "+" : ""}
              {p.delta})
            </span>
          )}
        </div>
      )}
    </div>
  );
}
