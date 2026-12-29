// Online play (docs/plans/online-play.md): with online play on, the game
// itself produces the result (`settle.ts`), so players do not submit results
// — neither in the portal nor at the kiosk. The arbiter's result entry stays.
// Pure; the routes answer 409 `{ error: apiError.onlinePlayResults, code }`.

/** The `code` of the portal / kiosk refusal. */
export const ONLINE_PLAY_RESULTS_CODE = "ONLINE_PLAY_RESULTS";

/** The `apiError` key of that refusal. */
export const ONLINE_PLAY_RESULTS_KEY = "onlinePlayResults";

/** Whether players may submit (or confirm) results: not in an online tournament. */
export function acceptsPlayerResults(tournament: { onlinePlay: boolean }): boolean {
  return !tournament.onlinePlay;
}
