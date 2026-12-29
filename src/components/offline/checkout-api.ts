/**
 * The request of the checkout banner's "Release" (break-glass,
 * `DELETE /api/tournaments/[id]/offline/checkout`,
 * docs/plans/offline-single-binary.md, Phase 3a). Pinned by
 * __tests__/checkout-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";

export const checkoutUrl = (tournamentId: string) =>
  `/api/tournaments/${encodeURIComponent(tournamentId)}/offline/checkout`;

export function releaseCheckout(
  tournamentId: string,
  reason: string,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<{ released: true; syncRevision: number }, { error?: string; code?: string }>> {
  return apiFetch(checkoutUrl(tournamentId), { method: "DELETE", body: { reason }, fetchImpl });
}
