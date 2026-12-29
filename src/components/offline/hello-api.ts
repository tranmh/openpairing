/**
 * The requests of the daily hello's switch, notice and update hint
 * (docs/plans/offline-single-binary.md, Phase 3c): `/api/offline/local/hello`.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { HelloView } from "@/lib/offline/hello";

type F = ApiFetchOptions["fetchImpl"];

export const HELLO_URL = "/api/offline/local/hello";

export function putHello(
  body: { enabled?: boolean; disclosureSeen?: true; dismissedVersion?: string },
  fetchImpl?: F,
): Promise<ApiResult<{ hello: HelloView }>> {
  return apiFetch(HELLO_URL, { method: "PUT", body, fetchImpl });
}
