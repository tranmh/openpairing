# src/lib/kiosk

Kiosk surface helpers: URL config parsing, JSON-serializable snapshots, and shared types.

The kiosk page at `src/app/public/kiosk/[slugOrId]/` is a sibling of `public/tournaments/` so it bypasses the `PublicTournamentChrome` tab row (`data-testid="public-nav"`) / print banner layout. SSR fetches initial snapshots; the client `<KioskShell>` polls + rotates.

## Files

- `parse-config.ts` — parses kiosk URL parameters (views, interval, etc.)
- `url-builder.ts` — builds kiosk URLs from a setup form
- `index.ts` — the snapshot API: JSON-serializable snapshots consumed by the kiosk SSR shell, the `/api/public/tournaments/[slugOrId]/snapshot/*` polling endpoints, the public JSON download and the landing loaders. One module per builder:
  - `standings-snapshot.ts` (`getStandingsSnapshot`), `pairings-snapshot.ts` (`getPairingsSnapshot`), `latest-results-snapshot.ts` (`getLatestResultsSnapshot`), `crosstable-snapshot.ts` (`getCrosstableSnapshot`), `ko-bracket-snapshot.ts` (`getKoBracketSnapshot`), `matchday-snapshot.ts` (`getMatchDaySnapshot`, see "League divisions");
  - shared internals: `types.ts` (every snapshot shape), `shared.ts` (timestamp, tournament meta, live-game refs), `stage-pipeline.ts` (`loadKioskStages`: the stage on show via `pickActiveStage`, its scope via `resolveStageScope`, round labels), `final-ranking.ts` (the Endstand of a completed pipeline).
- `snapshots.ts` — re-exports `index.ts`. **Production code imports the snapshots from `@/lib/kiosk/snapshots`**: the route, page, public-JSON and landing tests `vi.mock` that path, so importing a builder from its own module would bypass their mocks. The builders do not call each other.

## Stage awareness

`stage-pipeline.ts` keeps its own `stage.findMany` (a thin adapter, not `loadPublicStagePipeline`): it selects no `rounds` column, and that query is pinned by `__tests__/snapshots-characterization.test.ts`. The stage pick, the scope and the completed-rounds query are the shared ones from `src/lib/stages/` (see "Stage scope" in `src/lib/CLAUDE.md`). One suspected defect is kept on purpose and marked "Difference to verify" at the call: an empty roster is passed as `entrantIds: []` (no filter).

## Grouped stages (open issues A12)

A grouped round-robin stage on show (`StageGroup`s; only ROUND_ROBIN and RR_TEAM stages carry them) is one table per group, never one table across the groups. The standings and crosstable snapshots call `loadKioskStages(id, { groups: true })`, which reads the groups of a round-robin stage only (`groups: "perGroup"`, `onAllGroupsEmpty: "ungrouped"`), and answer a new union member `variant: "grouped"` (`kind` individual / team; `groups[]` in `StageGroup.index` order: `{ groupId, index, label, rows, tiebreakColumns, tiebreaksDroppedUnrated? }` for standings, `{ groupId, index, label, rows }` for the crosstable). The snapshot JSON is a public contract (polling endpoints, `standings.json` / `crosstable.json`, the public JSON bundle): an ungrouped stage answers exactly the shapes it did, the grouped variant was added beside them, its rows carry the fields of the ungrouped rows only (the PII key set is pinned in `__tests__/snapshots-grouped-stage.test.ts`). `?category=` filters each group table as it does the ungrouped one (the shared `filterRowsByCategoryId`, re-ranked within the group); a group left without a row is omitted (review finding 5). The views stack the group tables under an `h3` naming each one (`aria-labelledby`), as the WAM groups are stacked; the landing loaders skip a grouped snapshot as they skip WAM. A single-stage round robin can be grouped too (`groupCount` on its implicit stage): `loadKioskStages` then answers no stage context (no `stages` / `activeStageId`, as for every single-stage tournament) but the groups, so its snapshots are grouped the same way; only a round-robin single stage pays the group query. A WAM stage on show (a plain WAM, or stage 0 of a WAM → knockout pipeline) carries its `Player.group` labels as groups (`loadWamGroupScopes`, two or more labels, `groupId` = the label): the crosstable snapshot answers `variant: "grouped"`, each matrix ranked by the WAM group table (`loadGroupStandings`); the standings snapshot keeps its `variant: "wam"` (final review, finding 2).

## League divisions (team leagues, Phase 6 item 8)

- **Team table**: a division of a league season (`loadIsLeagueDivision`: no query outside an event) adds `leagueDivision: true` and `withdrawn: true` on a withdrawn team's row to the `team` variant; the view then names the tiebreak columns in a legend (`tiebreakName`, `src/lib/tiebreak/label-key.ts`: `tiebreak.labels`, English fallback) and mutes the row. Zones, deduction marks and footnotes (incl. unconfirmed / held back) were already there. Every other snapshot is unchanged (characterization).
- **Match day** (`matchday` view, `/snapshot/matchday`): the round on show (`pickMatchDayRound`: the first round not COMPLETED with a match neither decided nor postponed, else the last open round, else the last completed; `?round=` picks a paired round of the stage) as public match cards (`loadPublicMatchCards`: held / unconfirmed / official per `reportVisibility`, names per the lineup rule, club remark only). Variants `matchday` / `empty` / `unsupported` (not a league division, one tournament read). The setup offers it for league divisions only; the kiosk page drops the token for any other tournament (no views left: the defaults).

## Anonymous result-submit

Kiosk-side result submission uses the existing `ResultSubmission` queue with sentinel email `kiosk@anonymous.local` (constant in `src/lib/validations/kiosk-config.ts`). Don't bypass the queue — the arbiter still approves.

## Rotation/polling

The KioskShell component drives a *single* master timer that handles both rotate + poll. One fetch per `interval`. Don't spin up additional timers per view. A snapshot whose `variant` the bundle does not know (`src/components/kiosk/snapshot-variant.ts`: standings, team standings, crosstable, matchday) is not cast and drawn: the shell shows the `kiosk.reloadNeeded` notice and reloads the page once (a `sessionStorage` marker stops a loop). Adding a snapshot variant: add it there too, and remember that tabs opened before the deploy run the old bundle (`docs/qa/kiosk-mode.md`, "Rotation + polling").

## References

- Plan: `docs/plans/kiosk-mode.md`
- QA matrix: `docs/qa/kiosk-mode.md`

## Commands

```bash
npx vitest run src/lib/kiosk
```
