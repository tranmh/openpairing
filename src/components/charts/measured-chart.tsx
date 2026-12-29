"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Renders a recharts chart sized to its container's measured width, WITHOUT
 * recharts' ResponsiveContainer.
 *
 * ResponsiveContainer initializes its size to -1×-1 and only updates after its
 * ResizeObserver fires a tick later; on that first render it logs
 * "The width(-1) and height(-1) of chart should be greater than 0 …" — once per
 * mount, every mount, regardless of SSR vs client. Measuring the width
 * ourselves and rendering the chart only once width > 0 avoids that render
 * entirely.
 *
 * Height is fixed (charts here are not aspect-driven). The child render-prop
 * receives the measured pixel width to pass to the recharts chart component
 * (e.g. `<LineChart width={width} height={height}>`).
 */
export function MeasuredChart({
  height,
  className,
  children,
}: {
  height: number;
  className?: string;
  children: (width: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? 0);
      // setState inside the observer callback (not the effect body) — only
      // updates when the measured width actually changes.
      setWidth((prev) => (w > 0 && w !== prev ? w : prev));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className} style={{ width: "100%", height, minWidth: 0 }}>
      {width > 0 ? children(width) : null}
    </div>
  );
}
