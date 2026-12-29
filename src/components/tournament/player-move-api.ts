/**
 * The move request of PlayerMoveDialog. Pinned by
 * __tests__/player-move-client.test.tsx (URL, method, body); `fetchImpl` is
 * the test seam. Toasts stay at the call site.
 */
import { apiFetch, type ApiFetchOptions, type ApiResult } from "@/lib/client/api-fetch";
import type { BlockErrorBody } from "@/components/blocks/blocks-api";
import type { MoveBody, MoveResult } from "./player-move-logic";

/**
 * POST the move. After either tournament started the server answers a 409
 * block (MOVE_SOURCE_STARTED / MOVE_DEST_STARTED — accept resends with the
 * acknowledgement; MOVE_OPEN_GAME — a way out); the error body is read
 * leniently.
 */
export function movePlayers(
  tournamentId: string,
  body: MoveBody,
  fetchImpl?: ApiFetchOptions["fetchImpl"],
): Promise<ApiResult<MoveResult, BlockErrorBody>> {
  return apiFetch<MoveResult, BlockErrorBody>(`/api/tournaments/${tournamentId}/players/move`, {
    method: "POST",
    body,
    errorBody: "lenient",
    fetchImpl,
  });
}
