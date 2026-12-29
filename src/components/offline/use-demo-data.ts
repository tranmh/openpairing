"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangedDemoTournament, DemoDataStatus } from "@/lib/offline/demo-data/status";
import { fetchDemoDataStatus, loadDemoData, removeDemoData, type DemoDataRefusal } from "./demo-data-api";
import { DEMO_DATA_POLL_MS, isRunning } from "./demo-data-logic";

export type DemoDataActionResult =
  | { ok: true }
  | { ok: false; error: string | undefined; code?: DemoDataRefusal["code"] };

/**
 * The demo data's state on the page: starts from the server's state (no
 * flash), polls while a load or removal runs, and calls `onSettled` once a
 * job ends (the page refreshes its tournament list).
 */
export function useDemoData(initial: DemoDataStatus, onSettled: (status: DemoDataStatus) => void) {
  const [status, setStatus] = useState<DemoDataStatus>(initial);
  const [pending, setPending] = useState(false);
  const [changed, setChanged] = useState<ChangedDemoTournament[] | null>(null);
  const settledRef = useRef(onSettled);
  useEffect(() => {
    settledRef.current = onSettled;
  });

  const running = isRunning(status);
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetchDemoDataStatus();
        if (cancelled || !res.ok) return;
        setStatus(res.data);
        if (!isRunning(res.data)) settledRef.current(res.data);
      } catch {
        // A missed poll is retried on the next tick.
      }
    }, DEMO_DATA_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running]);

  async function load(): Promise<DemoDataActionResult> {
    setPending(true);
    try {
      const res = await loadDemoData();
      if (!res.ok) return { ok: false, error: res.error, code: res.body.code };
      setStatus(res.data);
      return { ok: true };
    } finally {
      setPending(false);
    }
  }

  /** `confirmChanged`: after the dialog naming the changed tournaments. */
  async function remove(confirmChanged: boolean): Promise<DemoDataActionResult> {
    setPending(true);
    try {
      const res = await removeDemoData(confirmChanged);
      if (!res.ok) {
        if (res.body.code === "DEMO_DATA_CHANGED") {
          setChanged(res.body.tournaments ?? []);
          return { ok: true };
        }
        return { ok: false, error: res.error, code: res.body.code };
      }
      setChanged(null);
      setStatus(res.data);
      return { ok: true };
    } finally {
      setPending(false);
    }
  }

  function dismissChanged() {
    setChanged(null);
  }

  return { status, pending, changed, load, remove, dismissChanged };
}
