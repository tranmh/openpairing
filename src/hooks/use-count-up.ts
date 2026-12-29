"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

const DEFAULT_DURATION_MS = 1200;

/**
 * Pure ease-OUT interpolation. `t` is the normalized progress in [0, 1].
 * Front-loaded (cubic ease-out) so the number sprints up then settles.
 * No rounding here — callers round for display.
 */
export function countUpValue(start: number, target: number, t: number): number {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
  const eased = 1 - Math.pow(1 - clamped, 3);
  return start + (target - start) * eased;
}

/**
 * Animates a number from 0 up to `target` over `durationMs` using an ease-out
 * curve. Respects `prefers-reduced-motion` (returns the target immediately, no
 * animation). SSR-safe: `requestAnimationFrame` is only touched inside the
 * effect, which never runs on the server.
 */
export function useCountUp(
  target: number,
  opts?: { durationMs?: number },
): number {
  const reduced = useReducedMotion();
  const duration = opts?.durationMs ?? DEFAULT_DURATION_MS;
  const [value, setValue] = useState(reduced ? target : 0);

  useEffect(() => {
    // Reduced motion: skip the animation entirely. The returned value is
    // derived as `target` below, so there's no synchronous setState here.
    if (reduced) return;

    let raf = 0;
    let startTime: number | null = null;

    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      setValue(Math.round(countUpValue(0, target, t)));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, reduced]);

  // When reduced motion is on, always show the final value (covers the case
  // where the preference flips on after mount).
  return reduced ? target : value;
}
