import {
  sortCriterionOverride,
  type SortWarningState,
} from "./sort-warning-dialog";

/**
 * "Sort now and continue" in the pre-R1 sort dialog, shared by the three
 * pairing views so they cannot drift apart.
 *
 * Sorts what the server flagged (team list for team types, player list
 * otherwise), sending the chosen criterion when it differs from the
 * tournament's, then retries generation WITHOUT `force`: whatever still
 * fails the check — or newly fails it under a changed criterion (e.g. board
 * order, which is evaluated under `sortingDisplay`) — comes back as a fresh
 * 409 and re-opens the dialog. Only "Continue anyway" sends `force`.
 *
 * Returns false when the sort request failed (nothing generated).
 */
export async function sortAndContinue(args: {
  tournamentId: string;
  isTeam: boolean;
  warning: SortWarningState;
  fetch: typeof fetch;
  /** The view's generate handler, called without force. */
  generate: () => Promise<void>;
  onSortError: (message?: string) => void;
}): Promise<boolean> {
  // Taken into a local and called bare: the views pass the global fetch,
  // which the browser refuses to run with `args` as its receiver
  // ("Illegal invocation").
  const { tournamentId, isTeam, warning, generate, onSortError, fetch: doFetch } = args;
  const override = sortCriterionOverride(warning);

  let request: { url: string; body: Record<string, unknown> } | null = null;
  if (isTeam && warning.violations.teamOrder) {
    request = {
      url: `/api/tournaments/${tournamentId}/teams/sort`,
      body: { mode: "rating_avg", ...override },
    };
  } else if (!isTeam && warning.violations.players) {
    request = {
      url: `/api/tournaments/${tournamentId}/players/resort`,
      body: { ...override },
    };
  }

  if (request) {
    const res = await doFetch(request.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      onSortError(data.error);
      return false;
    }
  }

  await generate();
  return true;
}
