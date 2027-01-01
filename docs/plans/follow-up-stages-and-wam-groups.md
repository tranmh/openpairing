# Follow-up stages, final groups and WAM groups

## What existed

- `Stage` pipelines (docs/plans/multi-stage-pipeline.md): one tournament, stages strictly one after another, one active stage. Knockout format, games per match, time control and tiebreaks belong to the tournament, not to a stage. A Swiss or round-robin stage fed by a cut cannot be paired (STAGE_SYSTEM_NOT_WIRED). Several finals side by side are not possible.
- Double elimination with a split start: always half and half.
- WAM: group size 4 or 6, no club rule, no preview edit, no group view, no group sheet.

## Decisions

1. **A further stage is a tournament of its own, linked to the one before it** (`TournamentFollowUp`). Every format and every setting (rounds, games per match, time control, tiebreaks, double elimination) then works per stage, several finals run at the same time, and no code that pairs a running tournament changes. It can be edited in the normal settings until its first round exists. A final may have follow-ups itself.
2. Existing pipelines keep working unchanged. The wizard no longer offers the old builder: a checkbox "more stages follow" leads to the new page after the tournament is created.
3. The rule who goes where is one list on the source (`TournamentFollowUpPlan.rules`): place from–to → a final (optionally upper / lower bracket) or "eliminated". With groups the places count per group. Gaps and overlaps are warnings while editing; an overlap or gap blocks the transfer until resolved by hand.
4. The transfer copies the players (teams with their members) into the finals, seeded by place, then group. Before it a preview shows who goes where; every entrant can be moved by hand. It can be repeated until the final has a round.
5. `Tournament.koUpperStartCount` / `koLowerStartCount`: how many start in the upper / lower bracket. NULL = the old half-and-half rule. Fewer players than set: the lower bracket is short and its best seeded get byes; more: the surplus starts in the lower bracket. Shown before round 1.
6. WAM groups are drawn on the server (`lib/wam/group-assignment.ts`): size any 3–12, only the lowest groups deviate. Clubs are kept apart by swaps of at most one group. `Player.wamRatingBoost` counts for the draw only and is in the global omit of `db.ts`, so no other read hands it out.

## Tournament types

Follow-ups: all seven types as source and target; individual feeds individual, team feeds team. Split start: KNOCKOUT only (team brackets are single elimination). WAM groups, view and sheets: WAM only.

## Migration `20270101120000_follow_up_stages_wam_boost`

Two new tables, two nullable columns on `Tournament`, one column with a constant default on `Player`. No row is rewritten, no data changes. Locks: ACCESS EXCLUSIVE on `Tournament` and `Player` for the catalog change only (milliseconds). Rollback: drop the two tables and three columns; the finals stay as ordinary tournaments.

## Where it lives

- `src/lib/follow-up/`, `src/app/api/tournaments/[id]/follow-ups/` (+ `transfer`), page `(dashboard)/tournaments/[id]/stages`, `src/components/follow-up/`. `TournamentFollowUp.entrants` stores who came from the source (source id → id in the final), so a repeated transfer replaces only those.
- `src/lib/wam/{group-size-solver,group-assignment,separate-clubs,load-draw,group-view,group-sheets}.ts`, `src/components/wam/`, `src/app/print/[id]/groups/`.
- Removing a stage deletes its linked tournament (the ordinary tournament DELETE); it is offered only before its first round.
