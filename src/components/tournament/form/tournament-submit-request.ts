import { apiFetch, type ApiResult } from "@/lib/client/api-fetch";
import type { TournamentFormValues } from "@/lib/validations/tournament";
import { blockOf, type BlockPayload } from "@/components/blocks/blocks-logic";
import { isFideModeLocked } from "../fide-mode-break-glass-dialog";

/** What the form does with a refused save. */
export type SubmitFailure =
  /** FIDE-mode hard lock: the break-glass confirmation re-sends with `breakGlass: true`. */
  | { kind: "breakGlass" }
  /** An explained block (final review): the BlockedActionDialog with its reason and ways out. */
  | { kind: "block"; block: BlockPayload }
  /** Anything else: a toast with the API's message (or the fallback). */
  | { kind: "error"; message: string };

/**
 * Decide how the settings form answers a refused save. The settings PUT
 * answers its locks (knockout bracket shape, Chess960, rounds below a round
 * that exists, a test copy's visibility) as explained blocks; the FIDE-mode
 * lock keeps its own break-glass dialog.
 */
export function submitFailure(status: number, body: unknown, fallback: string): SubmitFailure {
  if (isFideModeLocked(body)) return { kind: "breakGlass" };
  const block = status === 409 ? blockOf(body) : null;
  if (block) return { kind: "block", block };
  const error = (body as { error?: unknown } | null)?.error;
  return { kind: "error", message: typeof error === "string" ? error : fallback };
}

export interface TournamentSubmitRequest {
  mode: "create" | "edit";
  /** The edited tournament's id (`initialData?.id`); unused on create. */
  tournamentId: string | undefined;
  data: TournamentFormValues;
  /** FIDE-mode break-glass retry: re-sends `data` with `breakGlass: true`. */
  breakGlass: boolean;
  /** Injectable fetch for tests; defaults to the global `fetch`. */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

/**
 * The save request of TournamentForm: POST /api/tournaments on create, PUT
 * /api/tournaments/<id> on edit (pinned by __tests__/tournament-submit-request.test.ts).
 *
 * Success body: `{ id }`, read as JSON (a non-JSON body rejects, landing in
 * the caller's catch). Error body: read leniently, so a non-JSON error answers
 * `body: {}` and the caller keeps its generic "saveFailed (status)" message.
 */
export function sendTournamentForm({
  mode,
  tournamentId,
  data,
  breakGlass,
  fetchImpl,
}: TournamentSubmitRequest): Promise<ApiResult<{ id: string }>> {
  const url = mode === "create" ? "/api/tournaments" : `/api/tournaments/${tournamentId}`;
  const method = mode === "create" ? "POST" : "PUT";

  return apiFetch<{ id: string }>(url, {
    method,
    body: breakGlass ? { ...data, breakGlass: true } : data,
    errorBody: "lenient",
    fetchImpl,
  });
}
