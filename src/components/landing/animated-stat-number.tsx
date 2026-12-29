"use client";

import { useCountUp } from "@/hooks/use-count-up";

/**
 * Client island that animates a numeric stat from 0 up to `value` on mount
 * (count-up), respecting reduced-motion via {@link useCountUp}. `format`
 * controls how each frame's integer is rendered; defaults to a locale-aware
 * thousands-separated string. The `title` always shows the final value so the
 * exact number is reachable mid-animation.
 */
export function AnimatedStatNumber({
  value,
  format,
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const fmt = format ?? ((n: number) => n.toLocaleString());
  const current = useCountUp(value);
  return <span title={fmt(value)}>{fmt(current)}</span>;
}
