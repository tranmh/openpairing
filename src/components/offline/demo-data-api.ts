/**
 * The requests of the offline binary's demo data (`/api/offline/demo-data`,
 * docs/plans/offline-single-binary.md, Phase 2c). Pinned by
 * __tests__/demo-data-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { ChangedDemoTournament, DemoDataStatus } from "@/lib/offline/demo-data/status";

export const DEMO_DATA_URL = "/api/offline/demo-data";

/** The refusal body (409): `code` names it; DEMO_DATA_CHANGED lists the changed tournaments. */
export interface DemoDataRefusal {
  error?: string;
  code?: "DEMO_DATA_EXISTS" | "DEMO_DATA_BUSY" | "DEMO_DATA_NONE" | "DEMO_DATA_CHANGED";
  tournaments?: ChangedDemoTournament[];
  [k: string]: unknown;
}

export function fetchDemoDataStatus(
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<DemoDataStatus, DemoDataRefusal>> {
  return apiFetch<DemoDataStatus, DemoDataRefusal>(DEMO_DATA_URL, { cache: "no-store", fetchImpl });
}

export function loadDemoData(
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<DemoDataStatus, DemoDataRefusal>> {
  return apiFetch<DemoDataStatus, DemoDataRefusal>(DEMO_DATA_URL, { method: "POST", fetchImpl });
}

/** `confirmChanged`: remove the tournaments the user changed too (after the confirmation naming them). */
export function removeDemoData(
  confirmChanged: boolean,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<DemoDataStatus, DemoDataRefusal>> {
  return apiFetch<DemoDataStatus, DemoDataRefusal>(
    confirmChanged ? `${DEMO_DATA_URL}?confirm=changed` : DEMO_DATA_URL,
    { method: "DELETE", fetchImpl },
  );
}
