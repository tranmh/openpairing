/**
 * The convert dialog's request (`ConvertTypeButton`): PUT
 * /api/tournaments/:id {action:"convertType", …}. `acks` are the explained
 * blocks accepted in the BlockedActionDialog on a retry; they join the
 * acknowledgements the body already carries.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";

type FetchImpl = ApiFetchOptions["fetchImpl"];

export interface ConvertTypeResult {
  type?: string;
  conversion?: {
    mode: "in-place" | "append-stage" | "adopt-stage";
    targetType: string;
    keptRounds: number[];
    deletedRounds: number[];
    totalRounds: number | null;
    transitionPending?: boolean;
  };
}

export function convertTournamentType(
  tournamentId: string,
  body: Record<string, unknown>,
  acks: string[] = [],
  fetchImpl?: FetchImpl,
): Promise<ApiResult<ConvertTypeResult, BlockErrorBody>> {
  const sent = Array.isArray(body.acknowledge) ? (body.acknowledge as string[]) : [];
  const acknowledge = [...new Set([...sent, ...acks])];
  return apiFetch<ConvertTypeResult, BlockErrorBody>(`/api/tournaments/${tournamentId}`, {
    method: "PUT",
    body: acknowledge.length > 0 ? { ...body, acknowledge } : body,
    parse: "lenient",
    errorBody: "lenient",
    fetchImpl,
  });
}
