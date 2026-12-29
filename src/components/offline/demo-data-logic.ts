/**
 * Pure decisions of the demo-data panel (docs/plans/offline-single-binary.md,
 * Phase 2c). Pinned by __tests__/demo-data-logic.test.ts.
 */
import type { DemoDataStatus } from "@/lib/offline/demo-data/status";

/**
 * What the panel shows:
 * - `offer`: the card "See it in action — load demo tournaments" (no demo
 *   data and the tournament list is empty);
 * - `progress`: a load or removal runs;
 * - `loaded`: the discreet "Demo data loaded — remove" line;
 * - `problem`: a failed or cut-off run, with "remove";
 * - `hidden`: nothing (no demo data and the user has tournaments of their own).
 */
export type DemoDataView = "offer" | "progress" | "loaded" | "problem" | "hidden";

export function demoDataView(status: DemoDataStatus, listEmpty: boolean): DemoDataView {
  switch (status.state) {
    case "none":
      return listEmpty ? "offer" : "hidden";
    case "loading":
    case "removing":
      return "progress";
    case "loaded":
      return "loaded";
    case "failed":
    case "incomplete":
      return "problem";
  }
}

/** A job runs: the panel polls the state. */
export function isRunning(status: DemoDataStatus): boolean {
  return status.state === "loading" || status.state === "removing";
}

/** 0..100, never NaN. */
export function progressPercent(status: DemoDataStatus): number {
  const p = status.progress;
  if (!p || p.total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((p.done / p.total) * 100)));
}

/** How often the panel asks for the state while a job runs. */
export const DEMO_DATA_POLL_MS = 1000;
