"use client";

import { useState } from "react";
import type { ChecklistEntry } from "@/lib/checklist/build-checklist";
import { apiFetch } from "@/lib/client/api-fetch";

export interface ChecklistData {
  entries: ChecklistEntry[];
  totalRounds: number;
}

/**
 * Fetch the pairings checklist for a tournament. Plain async function (not a
 * hook) so it is directly unit-testable by mocking `global.fetch` — mirrors
 * pairings-view.tsx's original `fetchChecklist` body minus the loading flag.
 */
export async function fetchChecklistData(tournamentId: string): Promise<ChecklistData | null> {
  const res = await apiFetch<ChecklistData>(`/api/tournaments/${tournamentId}/checklist`, {
    errorBody: "skip",
  });
  if (res.ok) {
    return res.data;
  }
  return null;
}

/**
 * State + fetch-on-open wiring for the pairings checklist panel toggled from
 * the round bar. Extracted from pairings-view.tsx unchanged: same three
 * state variables (`showChecklist`, `checklistData`, `checklistLoading`) and
 * the same open/close/fetch behavior.
 */
export function useChecklist(tournamentId: string) {
  const [showChecklist, setShowChecklist] = useState(false);
  const [checklistData, setChecklistData] = useState<ChecklistData | null>(null);
  const [checklistLoading, setChecklistLoading] = useState(false);

  async function fetchChecklist() {
    setChecklistLoading(true);
    try {
      const data = await fetchChecklistData(tournamentId);
      if (data) setChecklistData(data);
    } finally {
      setChecklistLoading(false);
    }
  }

  function toggleChecklist() {
    if (!showChecklist) {
      setShowChecklist(true);
      fetchChecklist();
    } else {
      setShowChecklist(false);
    }
  }

  function closeChecklist() {
    setShowChecklist(false);
  }

  return {
    showChecklist,
    checklistData,
    checklistLoading,
    toggleChecklist,
    closeChecklist,
  };
}
