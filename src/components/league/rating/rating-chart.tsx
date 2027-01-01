"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter } from "next-intl";
import { ratingTicks } from "./rating-logic";

export interface ChartPoint {
  rating: number;
  /** "2026-12-30"; null = the start value. */
  day: string | null;
  label: string;
}

const HEIGHT = 220;
const PAD = { top: 12, right: 44, bottom: 24, left: 44 };

/**
 * A member's rating after every game (one line, so no legend). The pointer or
 * the arrow keys pick a game; the table below the chart holds the same values.
 */
export function RatingChart({ points, title }: { points: ChartPoint[]; title: string }) {
  const format = useFormatter();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(260, el.clientWidth)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const day = (d: string) => format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const ticks = ratingTicks(points.map((p) => p.rating));
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const x = (i: number) => PAD.left + (i / Math.max(1, points.length - 1)) * (width - PAD.left - PAD.right);
  const y = (r: number) => PAD.top + ((high - r) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom);
  const last = points.length - 1;
  const shown = active === null ? null : points[active];
  const pick = (clientX: number) => {
    const left = box.current!.getBoundingClientRect().left;
    const i = Math.round(((clientX - left - PAD.left) / (width - PAD.left - PAD.right)) * last);
    setActive(Math.min(last, Math.max(0, i)));
  };

  return (
    <div
      ref={box}
      dir="ltr"
      className="relative outline-none focus-visible:ring-2"
      tabIndex={0}
      role="img"
      aria-label={title}
      data-testid="rating-chart"
      onPointerMove={(e) => pick(e.clientX)}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        setActive((i) => Math.min(last, Math.max(0, (i ?? last) + (e.key === "ArrowRight" ? 1 : -1))));
      }}
    >
      <svg width={width} height={HEIGHT} aria-hidden="true" style={{ display: "block", fontSize: "0.6875rem", fill: "var(--bg-muted)" }}>
        {ticks.map((r) => (
          <g key={r}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(r)} y2={y(r)} stroke="var(--bg-rule)" />
            <text x={PAD.left - 8} y={y(r) + 4} textAnchor="end">
              {r}
            </text>
          </g>
        ))}
        {points[1]?.day && (
          <text x={x(1)} y={HEIGHT - 6} textAnchor={last > 1 ? "start" : "end"}>
            {day(points[1].day)}
          </text>
        )}
        {last > 1 && width > 420 && (
          <text x={x(last)} y={HEIGHT - 6} textAnchor="end">
            {day(points[last].day!)}
          </text>
        )}
        <polyline points={points.map((p, i) => `${x(i)},${y(p.rating)}`).join(" ")} fill="none" stroke="var(--bg-accent)" strokeWidth={2} strokeLinejoin="round" />
        {active !== null && <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--bg-muted)" />}
        <circle cx={x(active ?? last)} cy={y(points[active ?? last].rating)} r={5} fill="var(--bg-accent)" stroke="var(--bg-surface)" strokeWidth={2} />
        <text x={x(last) + 9} y={y(points[last].rating) + 4} style={{ fill: "var(--bg-ink)", fontWeight: 600 }}>
          {Math.round(points[last].rating)}
        </text>
      </svg>
      {shown && active !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 max-w-52 border px-2 py-1 text-xs"
          style={{ background: "var(--bg-surface)", borderColor: "var(--bg-rule2)", ...(x(active) > width / 2 ? { right: width - x(active) + 10 } : { left: x(active) + 10 }) }}
        >
          <div className="font-semibold">{Math.round(shown.rating)}</div>
          <div>{shown.label}</div>
          {shown.day && <div style={{ color: "var(--bg-muted)" }}>{day(shown.day)}</div>}
        </div>
      )}
    </div>
  );
}
