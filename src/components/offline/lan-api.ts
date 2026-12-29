/**
 * The requests of the LAN card (docs/plans/offline-single-binary.md,
 * Phase 4 A): `/api/offline/local/lan`.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { LanView } from "@/lib/offline/lan-view";

type F = ApiFetchOptions["fetchImpl"];

export const LAN_URL = "/api/offline/local/lan";

export function putLan(
  body: { allowOtherDevices?: boolean; arbiterSignIn?: boolean; preferredAddress?: string | null },
  fetchImpl?: F,
): Promise<ApiResult<{ lan: LanView }>> {
  return apiFetch(LAN_URL, { method: "PUT", body, fetchImpl });
}
