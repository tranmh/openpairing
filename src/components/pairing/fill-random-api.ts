/**
 * "Fill with random results" of a test copy (docs/plans/arbiter-flexibility.md,
 * Phase 6): `POST /api/tournaments/[id]/rounds/[n]/fill-random`. The request
 * is pinned by __tests__/fill-random-api.test.ts.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { FillRandomRequest } from "./fill-random-logic";

export interface FillRandomAnswer {
  seed: number;
  filled: number;
  roundNumber: number;
  status: "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED" | null;
}

export function fillRoundRandom(
  tournamentId: string,
  roundNumber: number,
  body: FillRandomRequest,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<FillRandomAnswer, BlockErrorBody>> {
  return apiFetch<FillRandomAnswer, BlockErrorBody>(
    `/api/tournaments/${tournamentId}/rounds/${roundNumber}/fill-random`,
    { method: "POST", body, fetchImpl },
  );
}
