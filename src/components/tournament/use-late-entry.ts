"use client";

import { useEffect, useState } from "react";
import { getLateEntry, type LateEntryEntity } from "./late-entry-api";
import {
  defaultSelection,
  missedRoundsBody,
  type LateEntryInfo,
  type LateEntryResult,
  type MissedRound,
  type MissedRoundsSelection,
} from "./late-entry-logic";

/**
 * What adding a participant to `tournamentId` now means (GET …/late-entry),
 * loaded whenever `enabled` turns on (the add sheet opens, a started move
 * target is chosen), and the arbiter's choice per missed round, preset to
 * zero points. A failed load shows nothing: the server still decides.
 */
export function useLateEntry(tournamentId: string | null, entity: LateEntryEntity, enabled: boolean) {
  const [info, setInfo] = useState<LateEntryInfo | null>(null);
  const [selection, setSelection] = useState<MissedRoundsSelection>({});

  useEffect(() => {
    if (!enabled || !tournamentId) return;
    const controller = new AbortController();
    getLateEntry(tournamentId, entity, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) return;
        setInfo(res.data);
        setSelection(defaultSelection(res.data));
      })
      .catch(() => {
        // Aborted (closed or another target chosen) or offline: no section.
      });
    return () => controller.abort();
  }, [tournamentId, entity, enabled]);

  // What a closed sheet or another target showed is dropped (adjusting state
  // during render, not in the effect).
  const key = enabled && tournamentId ? `${tournamentId}:${entity}` : null;
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setInfo(null);
    setSelection({});
  }

  function choose(roundNumber: number, result: LateEntryResult) {
    setSelection((s) => ({ ...s, [roundNumber]: result }));
  }

  /** Back to zero points everywhere ("save & add another"). */
  function resetSelection() {
    setSelection(defaultSelection(info));
  }

  /** The `missedRounds` to send with the add. */
  function body(): MissedRound[] {
    return missedRoundsBody(info, selection);
  }

  return { info, selection, choose, resetSelection, body };
}

export type LateEntryState = ReturnType<typeof useLateEntry>;
