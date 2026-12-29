import { blockOf, type BlockPayload } from "@/components/blocks/blocks-logic";

/**
 * POST /api/tournaments/[id]/teams/sort from the teams page (sort menu and
 * the pre-R1 notice's inline action). Returns the server's error message so
 * the caller can toast it instead of failing silently, and the explained
 * block of a 409 (RESORT_SCHEDULE_BOUND: a team round robin / bracket after
 * round 1) for the BlockedActionDialog.
 */
export async function postTeamSort(args: {
  tournamentId: string;
  mode: string;
  fetch: typeof fetch;
}): Promise<{ ok: true } | { ok: false; error?: string; block?: BlockPayload }> {
  // Called bare, never as `args.fetch(…)`: the browser's global fetch throws
  // "Illegal invocation" with `args` as its receiver.
  const doFetch = args.fetch;
  const res = await doFetch(`/api/tournaments/${args.tournamentId}/teams/sort`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: args.mode }),
  });
  if (res.ok) return { ok: true };
  const err = (await res.json().catch(() => ({}))) as { error?: string };
  const block = res.status === 409 ? blockOf(err) : null;
  return block ? { ok: false, error: err.error, block } : { ok: false, error: err.error };
}
