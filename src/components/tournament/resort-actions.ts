import { blockOf, type BlockPayload } from "@/components/blocks/blocks-logic";
import { isFideModeLocked } from "./fide-mode-break-glass-dialog";

export type ResortResult =
  | { kind: "ok" }
  | { kind: "fideLocked" }
  | { kind: "blocked" }
  | { kind: "error"; error?: string };

/**
 * Players-page requests to POST /players/resort (re-sort by rating, random
 * draw, mid-tournament re-rank), shared by every resort entry point so none
 * fails silently:
 *
 * - OK → `onPlayers(updated)` + `onSuccess()`.
 * - 409 FIDE_MODE_LOCKED (random draw / re-rank after round 1 under FIDE
 *   mode) → `onFideLocked(body)`: the caller opens the break-glass dialog and,
 *   on confirm, calls `confirmBreakGlass(body)`, which re-sends the same body
 *   with `breakGlass: true`.
 * - 409 with an explained block (RESORT_SCHEDULE_BOUND: a round robin / WAM
 *   / bracket after round 1) → `onBlocked(block)`: the caller shows the
 *   BlockedActionDialog (docs/plans/arbiter-flexibility.md, Phase 4).
 * - anything else → `onError(serverMessage)` (a toast).
 */
export function createResortActions(args: {
  tournamentId: string;
  fetch: typeof fetch;
  onPlayers: (players: unknown) => void;
  onSuccess: () => void;
  onError: (message?: string) => void;
  onFideLocked: (body: Record<string, unknown>) => void;
  onBlocked?: (block: BlockPayload) => void;
}) {
  // Called bare, never as `args.fetch(…)`: the browser's global fetch throws
  // "Illegal invocation" with `args` as its receiver.
  const doFetch = args.fetch;
  async function send(body: Record<string, unknown>): Promise<ResortResult> {
    const res = await doFetch(`/api/tournaments/${args.tournamentId}/players/resort`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      args.onPlayers(await res.json());
      args.onSuccess();
      return { kind: "ok" };
    }
    const err = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (isFideModeLocked(err) && body.breakGlass !== true) {
      args.onFideLocked(body);
      return { kind: "fideLocked" };
    }
    const block = res.status === 409 ? blockOf(err) : null;
    if (block && args.onBlocked) {
      args.onBlocked(block);
      return { kind: "blocked" };
    }
    args.onError(err.error);
    return { kind: "error", error: err.error };
  }

  return {
    post: (body: Record<string, unknown>) => send(body),
    confirmBreakGlass: (body: Record<string, unknown>) => send({ ...body, breakGlass: true }),
  };
}
