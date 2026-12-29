"use client";

import { useEffect, useState } from "react";
import { getReadiness } from "./blocks-api";
import type { Readiness } from "./blocks-logic";

/**
 * The next round's readiness (GET …/rounds/next/readiness), reloaded whenever
 * `refreshKey` changes (the view derives it from its rounds and their
 * statuses) or `reload()` is called. A failed load keeps the last answer: the
 * panel is an explanation, never a gate of its own.
 */
export function useReadiness(tournamentId: string, refreshKey: string, enabled = true) {
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getReadiness(tournamentId, undefined, controller.signal)
      .then((res) => {
        if (res.ok) setReadiness(res.data);
      })
      .catch(() => {
        // Aborted (a newer load superseded this one) or offline: keep the last answer.
      });
    return () => controller.abort();
  }, [tournamentId, refreshKey, nonce, enabled]);

  function reload() {
    setNonce((n) => n + 1);
  }

  return { readiness, reload };
}
