/**
 * Pure helpers of the Offline & Sync page (docs/plans/offline-single-
 * binary.md, Phase 3b, B): how a state looks, which actions a row shows and
 * which of them ask first, what a remote row offers. Pinned by
 * __tests__/sync-logic.test.ts.
 */
import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import type { LocalSyncStatus, RemoteRowState, SyncAction } from "@/lib/offline/sync";

export interface Tone {
  dot: string;
}

/** A state's dot colour (the word is always shown beside it). */
export function syncStatusTone(status: LocalSyncStatus): Tone {
  switch (status) {
    case "checked-out-clean":
      return { dot: "bg-emerald-600" };
    case "checked-out-dirty":
    case "pushing":
      return { dot: "bg-amber-500" };
    case "conflict":
    case "released-by-server":
      return { dot: "bg-red-600" };
    case "checked-in":
      return { dot: "bg-sky-600" };
    default:
      return { dot: "bg-muted-foreground" };
  }
}

/** The actions that ask for a confirmation first (they end or replace something). */
export const CONFIRMED_ACTIONS: ReadonlySet<SyncAction> = new Set<SyncAction>(["checkin", "uploadAsNew", "forget"]);

/** Order of the buttons in a row: the main action first. */
const ORDER: SyncAction[] = ["push", "retryPush", "checkin", "upload", "uploadAsNew", "fetchStatus", "forget"];

export function orderedActions(actions: readonly SyncAction[]): SyncAction[] {
  return ORDER.filter((a) => actions.includes(a));
}

/** What a server row offers on this laptop. */
export function remoteRowAction(state: RemoteRowState): "takeOffline" | "downloadAgain" | "open" | null {
  switch (state) {
    case "available":
      return "takeOffline";
    case "held-here-missing":
      return "downloadAgain";
    case "held-here":
      return "open";
    default:
      return null;
  }
}

/** Percent of a download, 0..100 (0 when the total is unknown). */
export function downloadPercent(received: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((received / total) * 100)));
}

/** A byte count for people (MB with one decimal under 10). */
export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
}

const UNLINKED: ReadonlySet<LocalSyncStatus> = new Set<LocalSyncStatus>(["local-only", "checked-in", "released-by-server"]);

/** The rows of "On this computer": every event, and every tournament not synced inside a linked event (that one is the event's row). */
export function visibleEntries(entries: readonly LocalSyncEntry[]): LocalSyncEntry[] {
  const linkedEvents = new Set(entries.filter((e) => e.kind === "event" && !UNLINKED.has(e.status)).map((e) => e.id));
  return entries.filter((e) => e.kind === "event" || !e.eventId || !linkedEvents.has(e.eventId));
}

/** The ways out of a sync block a view can perform (finding 73; ids of `@/lib/blocks/definitions`). */
export interface SyncWorkaroundHandlers {
  uploadAsNew?: () => void;
  openDownload?: () => void;
  retrySyncAction?: () => void;
  fetchSyncStatus?: () => void;
}

/** The workaround ids a view offers: those it has a handler for. */
export function syncWorkaroundIds(handlers: SyncWorkaroundHandlers): string[] {
  return (Object.keys(handlers) as (keyof SyncWorkaroundHandlers)[]).filter((k) => typeof handlers[k] === "function");
}

/** The server's download page (an outdated offline app's way out); null without a connection. */
export function serverDownloadUrl(serverUrl: string | null | undefined): string | null {
  if (!serverUrl) return null;
  try {
    return new URL("/download", serverUrl).toString();
  } catch {
    return null;
  }
}

/** The refusal code of a rating-list request by an account that is no arbiter (server and binary alike). */
export const ARBITER_ACCOUNT_REQUIRED = "ARBITER_ACCOUNT_REQUIRED";

/**
 * Must the rating-list card say "an arbiter account is needed" instead of
 * offering downloads? Known before any request when the connected account
 * (as the connect stored it) is no arbiter, else from the refusal of the
 * list request or of a download (docs/plans/offline-arbiter-activity.md).
 */
export function ratingListsNeedArbiter(s: { connected: boolean; arbiterAccount: boolean; remoteErrorCode?: string | null; failedCode?: string | null }): boolean {
  if (!s.connected) return false;
  return !s.arbiterAccount || s.remoteErrorCode === ARBITER_ACCOUNT_REQUIRED || s.failedCode === ARBITER_ACCOUNT_REQUIRED;
}

/** A failed rating-list download as the card shows it: which list, why, and whether Resume can continue it. */
export interface FailedRatingJob {
  remoteId: string;
  code: string;
  params: Record<string, string | number>;
  resumable: boolean;
  /** The list as the server still offers it (null: gone, nothing to retry). */
  list: { type: string; validityPeriod: string | null } | null;
}

export function failedRatingJob(
  job: { remoteId: string; state: string; error: { code: string; params: Record<string, string | number> } | null } | null,
  remote: readonly { id: string; type: string; validityPeriod: string | null }[],
): FailedRatingJob | null {
  if (!job || job.state !== "failed") return null;
  const code = job.error?.code ?? "UNKNOWN";
  const list = remote.find((l) => l.id === job.remoteId) ?? null;
  return { remoteId: job.remoteId, code, params: job.error?.params ?? {}, resumable: code === "INTERRUPTED" && list !== null, list: list ? { type: list.type, validityPeriod: list.validityPeriod } : null };
}
