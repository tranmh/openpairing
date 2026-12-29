/**
 * The kiosk snapshots: JSON-serializable data for the kiosk SSR shell, the
 * `/api/public/tournaments/[slugOrId]/snapshot/*` polling endpoints, the public
 * JSON download and the landing loaders. One module per snapshot builder; the
 * shared internals are `shared.ts` (timestamp, tournament meta, live-game refs),
 * `stage-pipeline.ts` (the stage on show, its scope and round labels) and
 * `final-ranking.ts` (the Endstand of a completed pipeline).
 *
 * Production code imports these through `./snapshots` (a re-export of this
 * file), the path the route and page tests `vi.mock`.
 */
export * from "./types";
export { getStandingsSnapshot } from "./standings-snapshot";
export { getPairingsSnapshot } from "./pairings-snapshot";
export { getLatestResultsSnapshot } from "./latest-results-snapshot";
export { getCrosstableSnapshot } from "./crosstable-snapshot";
export { getKoBracketSnapshot } from "./ko-bracket-snapshot";
export { getMatchDaySnapshot, loadMatchDayRoundNumber } from "./matchday-snapshot";
