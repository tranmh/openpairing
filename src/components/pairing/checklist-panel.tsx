"use client";

import { PairingsChecklist } from "@/components/pairing/pairings-checklist";
import type { ChecklistData } from "./use-checklist";

/**
 * Render fragment for the checklist toggle in pairings-view.tsx: loading
 * label, the checklist table, or nothing when the data hasn't arrived yet.
 * Extracted verbatim from the `showChecklist ? (...) : (...)` ternary's
 * true-branch.
 */
export function ChecklistPanel({
  loading,
  data,
  loadingLabel,
}: {
  loading: boolean;
  data: ChecklistData | null;
  loadingLabel: string;
}) {
  if (loading) {
    return (
      <div className="center" style={{ padding: "32px 0", color: "var(--bg-muted)" }}>
        {loadingLabel}
      </div>
    );
  }
  if (data) {
    return <PairingsChecklist entries={data.entries} totalRounds={data.totalRounds} />;
  }
  return null;
}
