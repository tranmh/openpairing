/**
 * The requests of the Offline & Sync page (`/api/offline/local/*`,
 * docs/plans/offline-single-binary.md, Phase 3b, B). Pinned by
 * __tests__/sync-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { LocalSyncEntry } from "@/lib/offline/binary-sync";
import type { LocalListRecord, ListUpdateState } from "@/lib/offline/binary-rating-lists";
import type { RatingJob } from "@/lib/offline/background-sync";
import type { RemoteListInfo } from "@/lib/offline/rating-list-transfer";
import type { RemoteRowState } from "@/lib/offline/sync";
import type { PublicConnection } from "@/lib/offline/sync-connection";

type F = ApiFetchOptions["fetchImpl"];

export interface SyncRefusal {
  error?: string;
  code?: string;
  serverMessage?: string | null;
  [k: string]: unknown;
}

export interface ServerSummary {
  account: { id: string; name: string | null; email: string | null };
  serverVersion: { backupVersion: string; migrationHead: string };
  release: { version: string } | null;
}

export interface ConnectionAnswer {
  connection: PublicConnection | null;
  server: ServerSummary | null;
  versionCode?: string | null;
  compatible?: boolean;
  appVersion?: string;
}

export interface RemoteItem {
  id: string;
  name: string;
  detail: string | null;
  status: string | null;
  state: RemoteRowState;
  heldDevice: string | null;
}

export interface RemotePage {
  items: RemoteItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface RatingListsAnswer {
  remote: (RemoteListInfo & { update: ListUpdateState })[];
  local: LocalListRecord[];
  job: RatingJob | null;
  remoteError: SyncRefusal | null;
}

export const LOCAL_URL = "/api/offline/local";

export function fetchConnection(check: boolean, fetchImpl?: F): Promise<ApiResult<ConnectionAnswer, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/connection${check ? "?check=1" : ""}`, { cache: "no-store", fetchImpl });
}

export function connectServer(baseUrl: string, token: string, fetchImpl?: F): Promise<ApiResult<ConnectionAnswer, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/connection`, { method: "PUT", body: { baseUrl, token }, fetchImpl });
}

export function disconnectServer(fetchImpl?: F): Promise<ApiResult<ConnectionAnswer, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/connection`, { method: "DELETE", fetchImpl });
}

export function fetchRemotePage(kind: "tournament" | "event", page: number, q: string, fetchImpl?: F): Promise<ApiResult<RemotePage, SyncRefusal>> {
  const params = new URLSearchParams({ kind, page: String(page) });
  if (q.trim()) params.set("q", q.trim());
  return apiFetch(`${LOCAL_URL}/remote?${params}`, { cache: "no-store", fetchImpl });
}

export function fetchLocalSync(fetchImpl?: F): Promise<ApiResult<{ connection: PublicConnection | null; entries: LocalSyncEntry[] }, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/sync`, { cache: "no-store", fetchImpl });
}

export type LocalAction = "takeOffline" | "downloadAgain" | "push" | "checkin" | "retryPush" | "upload" | "uploadAsNew" | "fetchStatus" | "forget";

export function runSyncAction(action: LocalAction, kind: "tournament" | "event", id: string, fetchImpl?: F): Promise<ApiResult<{ ok: true; result: unknown }, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/sync`, { method: "POST", body: { action, kind, id }, fetchImpl });
}

export function fetchRatingLists(fetchImpl?: F): Promise<ApiResult<RatingListsAnswer, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/rating-lists`, { cache: "no-store", fetchImpl });
}

/** Start a download, or (`resume`) continue an interrupted one where it stopped. */
export function startRatingDownload(remoteId: string, fetchImpl?: F, opts: { resume?: boolean } = {}): Promise<ApiResult<{ job: RatingJob }, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/rating-lists`, { method: "POST", body: opts.resume ? { remoteId, resume: true } : { remoteId }, fetchImpl });
}

export function deleteRatingList(remoteId: string, fetchImpl?: F): Promise<ApiResult<{ removed: boolean }, SyncRefusal>> {
  return apiFetch(`${LOCAL_URL}/rating-lists?remoteId=${encodeURIComponent(remoteId)}`, { method: "DELETE", fetchImpl });
}

/** The message of a refusal: the local text, the server's explanation beside it when it differs. */
export function refusalText(r: { error: string | undefined; body: SyncRefusal }, fallback: string): string {
  const main = r.error || fallback;
  const server = r.body?.serverMessage;
  return server && server !== main ? `${main} (${server})` : main;
}
