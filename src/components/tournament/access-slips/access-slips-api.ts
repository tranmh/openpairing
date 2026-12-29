/**
 * The requests of the access-slip page (docs/plans/offline-single-binary.md,
 * Phase 4 C): `/api/tournaments/[id]/walkin-slips`.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { LinkState } from "./access-slips-logic";

type F = ApiFetchOptions["fetchImpl"];

export interface IssuedSlipView {
  playerId: string;
  name: string;
  club: string | null;
  team: string | null;
  startingRank: number;
  code: string;
  accessUrl: string;
  expiresAt: string;
}

export interface IssueResponse {
  tournament: { id: string; name: string; slug: string };
  link: LinkState;
  slips: IssuedSlipView[];
}

const url = (id: string) => `/api/tournaments/${encodeURIComponent(id)}/walkin-slips`;

export function getSlipStatus(id: string, fetchImpl?: F): Promise<ApiResult<{ link: LinkState; slips: Array<{ playerId: string; expiresAt: string }> }>> {
  return apiFetch(url(id), { fetchImpl });
}

export function issueSlips(id: string, body: { playerIds?: string[]; only: "all" | "selected" | "missing" }, fetchImpl?: F): Promise<ApiResult<IssueResponse>> {
  return apiFetch(url(id), { method: "POST", body, fetchImpl });
}

export function revokeSlips(id: string, body: { playerIds?: string[] }, fetchImpl?: F): Promise<ApiResult<{ revoked: number }>> {
  return apiFetch(url(id), { method: "DELETE", body, fetchImpl });
}
