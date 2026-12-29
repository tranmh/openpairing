"use client";

import { useEffect, useState } from "react";
import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import type { PublicConnection } from "@/lib/offline/sync-connection";
import { blockOf, type BlockPayload } from "@/components/blocks/blocks-logic";
import { fetchLocalSync, runSyncAction, type LocalAction } from "./sync-api";

/** A failed action carries its explained block when it has a way out (finding 73); a plain refusal or a network failure does not. */
export type SyncActionOutcome =
  | { ok: true; lineupNotices?: number }
  | { ok: false; error: string | undefined; code?: string; serverMessage?: string | null; block?: BlockPayload | null };

/** Refresh interval of "On this computer" (the background push changes it). */
export const LOCAL_SYNC_POLL_MS = 15_000;

/**
 * The Offline & Sync page's local state: the connection and every local
 * event / tournament with its sync state, from the server render (no
 * flash), refreshed after each action and every 15 s; one action at a time
 * on the page (`busy` names the row).
 */
export function useOfflineSync(initial: { connection: PublicConnection | null; entries: LocalSyncEntry[] }) {
  const [connection, setConnection] = useState<PublicConnection | null>(initial.connection);
  const [entries, setEntries] = useState<LocalSyncEntry[]>(initial.entries);
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    const r = await fetchLocalSync();
    if (r.ok) {
      setConnection(r.data.connection);
      setEntries(r.data.entries);
    }
  }

  useEffect(() => {
    const timer = setInterval(() => {
      void refresh().catch(() => undefined);
    }, LOCAL_SYNC_POLL_MS);
    return () => clearInterval(timer);
  }, []);

  async function act(action: LocalAction, kind: "tournament" | "event", id: string): Promise<SyncActionOutcome> {
    setBusy(`${kind}:${id}`);
    try {
      const r = await runSyncAction(action, kind, id);
      await refresh().catch(() => undefined);
      // Team leagues, Phase 4: the server's cross-team lineup notices of a push.
      const notices = r.ok ? (r.data.result as { lineupNotices?: unknown[] } | null)?.lineupNotices?.length ?? 0 : 0;
      return r.ok ? { ok: true, ...(notices > 0 ? { lineupNotices: notices } : {}) } : { ok: false, error: r.error, code: r.body?.code, serverMessage: r.body?.serverMessage ?? null, block: blockOf(r.body) };
    } finally {
      setBusy(null);
    }
  }

  return { connection, setConnection, entries, busy, refresh, act };
}
