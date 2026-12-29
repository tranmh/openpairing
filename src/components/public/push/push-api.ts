/**
 * Requests of the "Notify me" dialog (docs/plans/web-push-notifications.md §4):
 * `PUT /api/public/tournaments/[slugOrId]/push/follows`,
 * `POST …/push/follows/query` and `GET …/push/targets` (the name list, loaded
 * when the dialog is first opened). Pinned by __tests__/push-api.test.ts.
 *
 * The answers are mapped to result kinds so the dialog can show a distinct
 * toast for each: 429 (too many attempts), 404 (push off / tournament no
 * longer public), 400 (the selection was refused), anything else.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { PushFollowTarget, PushFollowTargetView, PushPlayerOption, PushTeamOption } from "./push-logic";

export interface PushSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type FollowsResult =
  | { kind: "ok"; targets: PushFollowTargetView[] }
  | { kind: "rateLimited"; error?: string }
  | { kind: "unavailable"; error?: string }
  | { kind: "invalid"; error?: string; code?: string }
  | { kind: "failed"; status: number; error?: string };

export function followsUrl(slugOrId: string): string {
  return `/api/public/tournaments/${encodeURIComponent(slugOrId)}/push/follows`;
}

function mapResult(res: ApiResult<{ targets?: PushFollowTargetView[] }>): FollowsResult {
  if (res.ok) return { kind: "ok", targets: Array.isArray(res.data?.targets) ? res.data.targets : [] };
  if (res.status === 429) return { kind: "rateLimited", error: res.error };
  if (res.status === 404) return { kind: "unavailable", error: res.error };
  if (res.status === 400) {
    return { kind: "invalid", error: res.error, code: typeof res.body?.code === "string" ? res.body.code : undefined };
  }
  return { kind: "failed", status: res.status, error: res.error };
}

/** Replaces this device's follow set in the tournament; `targets: []` unfollows it. */
export async function saveFollows(
  slugOrId: string,
  body: { subscription: PushSubscriptionBody; locale: string; targets: PushFollowTarget[] },
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<FollowsResult> {
  return mapResult(
    await apiFetch<{ targets?: PushFollowTargetView[] }>(followsUrl(slugOrId), { method: "PUT", body, fetchImpl }),
  );
}

/** What this device (by its push endpoint) follows in the tournament. */
export async function queryFollows(
  slugOrId: string,
  endpoint: string,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<FollowsResult> {
  return mapResult(
    await apiFetch<{ targets?: PushFollowTargetView[] }>(`${followsUrl(slugOrId)}/query`, {
      method: "POST",
      body: { endpoint },
      fetchImpl,
    }),
  );
}

export type TargetsResult =
  | { kind: "ok"; players: PushPlayerOption[]; teams: PushTeamOption[] }
  | { kind: "failed"; status: number };

export function targetsUrl(slugOrId: string): string {
  return `/api/public/tournaments/${encodeURIComponent(slugOrId)}/push/targets`;
}

/**
 * The players (with team names) and teams the dialog offers. Any refusal is
 * one `failed` kind: the dialog shows its retryable error state either way.
 */
export async function fetchTargets(
  slugOrId: string,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<TargetsResult> {
  const res = await apiFetch<{ players?: PushPlayerOption[]; teams?: PushTeamOption[] }>(targetsUrl(slugOrId), {
    parse: "lenient",
    errorBody: "skip",
    fetchImpl,
  });
  if (!res.ok) return { kind: "failed", status: res.status };
  return {
    kind: "ok",
    players: Array.isArray(res.data?.players) ? res.data.players : [],
    teams: Array.isArray(res.data?.teams) ? res.data.teams : [],
  };
}
