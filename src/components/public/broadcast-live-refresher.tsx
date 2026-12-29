"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client/api-fetch";

const POLL_MS = 5_000;

/**
 * Polls the public broadcast snapshot endpoint with the last seen revision
 * (`?rev=N` → 304 while nothing changed) and re-renders the server page when
 * new moves were ingested. Renders nothing.
 */
export function BroadcastLiveRefresher({
  slugOrId,
  initialRevision,
}: {
  slugOrId: string;
  initialRevision: number;
}) {
  const router = useRouter();
  const revRef = useRef(initialRevision);

  useEffect(() => {
    revRef.current = initialRevision;
  }, [initialRevision]);

  useEffect(() => {
    const ctrl = new AbortController();
    const id = setInterval(async () => {
      try {
        const res = await apiFetch<{ revision?: number }>(
          `/api/public/tournaments/${slugOrId}/broadcast/snapshot?rev=${revRef.current}`,
          { cache: "no-store", signal: ctrl.signal, errorBody: "skip" },
        );
        if (res.status === 304 || !res.ok) return;
        const body = res.data;
        if (typeof body.revision === "number") revRef.current = body.revision;
        router.refresh();
      } catch {
        // transient — next tick retries
      }
    }, POLL_MS);
    return () => {
      clearInterval(id);
      ctrl.abort();
    };
  }, [slugOrId, router]);

  return null;
}
