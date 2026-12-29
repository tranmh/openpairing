/**
 * Pure series → SVG-coordinate math for the mini rating sparkline on the
 * player OG card (`/api/og/player/[slugOrId]`). Satori renders inline <svg>
 * with <path>, so the route only needs a `d` string — all geometry lives here
 * where it is unit-testable.
 *
 * Robustness contract:
 *   - non-finite values (NaN / ±Infinity) are dropped before layout
 *   - fewer than 2 usable points → null (the card omits the sparkline)
 *   - a flat series renders as a horizontal mid-height line
 *   - every emitted coordinate is clamped into the padded box
 */

export interface SparklineOptions {
  /** Total SVG width in px. */
  width: number;
  /** Total SVG height in px. */
  height: number;
  /** Inset kept clear on all four sides (default 0) so strokes aren't clipped. */
  padding?: number;
}

export interface SparklinePoint {
  x: number;
  y: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

/**
 * Map a value series onto evenly-spaced SVG coordinates (first value at the
 * left edge, last at the right; higher values towards the top, i.e. smaller
 * y). Returns null when fewer than 2 finite values remain or the box is
 * degenerate (non-positive drawable area).
 */
export function buildSparklinePoints(
  values: number[],
  options: SparklineOptions,
): SparklinePoint[] | null {
  const { width, height } = options;
  const padding = options.padding ?? 0;
  if (!Number.isFinite(width) || !Number.isFinite(height) || padding < 0) {
    return null;
  }

  const innerWidth = width - 2 * padding;
  const innerHeight = height - 2 * padding;
  if (innerWidth <= 0 || innerHeight <= 0) return null;

  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return null;

  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min;
  const step = innerWidth / (finite.length - 1);

  return finite.map((value, i) => {
    const x = padding + i * step;
    // Flat series: no vertical information — draw a mid-height line instead of
    // collapsing onto an arbitrary edge.
    const y =
      span === 0
        ? height / 2
        : padding + ((max - value) / span) * innerHeight;
    return {
      x: round2(clamp(x, padding, width - padding)),
      y: round2(clamp(y, padding, height - padding)),
    };
  });
}

/**
 * SVG path `d` attribute for the sparkline ("M x y L x y …"), or null when the
 * series can't produce one (see {@link buildSparklinePoints}).
 */
export function buildSparklinePath(
  values: number[],
  options: SparklineOptions,
): string | null {
  const points = buildSparklinePoints(values, options);
  if (!points) return null;
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
    .join(" ");
}
