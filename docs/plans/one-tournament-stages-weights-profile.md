# One tournament with stages, weighted sections, club requests, profile areas

## Decisions

1. **A stage stays a row of `Tournament`, but belongs to its main tournament** (`TournamentFollowUp.mainId`, the root of the tree; no such row = a tournament of its own). Nothing that pairs or scores a running tournament changes. Outside there is only the main tournament: every list, count, search, profile and statistic filters or folds by `mainId`.
2. **Address**: the public slug of a stage is `<main slug>~<n>`; `<main slug>~1` names the first stage; the plain slug opens the stage under way. The former slug of a stage is kept in `TournamentFollowUp.formerSlug` and redirects. `~` cannot occur in a slug somebody types, so there is no collision.
3. **Registration** exists for the main tournament only. A stage row refuses on every route, and the main tournament refuses once a further stage has a round. Players are replaced by hand in the stage.
4. **Board numbers** of finals side by side: every final gets a fixed block (the seats of the finals before it), so they stay unique whatever round each one is in.
5. **Final table**: the finals in the order of the places they play for, then who was eliminated, by the stage that eliminated them.
6. **Rules**: a place rule may run "to the end" (`to: null`) and may take only the best N of all groups (`best`). The comparison is relative: points made / points possible.
7. **Swiss in groups**: one stage with groups (`StageGroup`), each paired on its own inside the same round.
8. **Several games per pairing** in round robin and WAM use the Swiss encounters (one row per pairing), marked by `Tournament.encounterInSchedule`; an existing schedule keeps its rows.
9. **Sections of a stage** (`Tournament.roundPhases`, JSON text): ranges of rounds with format, time control and weight; the table total is the weighted sum and the only one that decides.
10. **Automatically fair**: largest number of games of a format / number of games of this format.
11. **Create wizard**: basics, system and stages, formats and weights, registration, summary. Stages are folded away; `lib/wizard/stage-plan.ts` checks the plan at once. The tournament is created first, then its stages; if a stage fails, the arbiter lands on the Stages page with a notice. Entries stay in the session storage.
12. **Club requests**: a signed-in account asks, a club admin decides (new member or an existing unlinked one). One row per club and account.
13. **Profile**: statistics, tournaments, games. A place is shown only for finished tournaments; of a tournament in stages it is the place of the final table.

## Migrations

| Migration | Changes | Survives | Lock | Rollback |
| --- | --- | --- | --- | --- |
| `20270201120000_stages_in_one_tournament` | four columns on `TournamentFollowUp`; the public slug of each existing stage becomes `<main>~<n>` | players, rounds, results; old addresses redirect (`formerSlug`) | short ACCESS EXCLUSIVE on `TournamentFollowUp`, row locks on the stages | set `Tournament.publicSlug` back from `formerSlug`, then drop the columns |
| `20270202120000_round_phases` | two columns with constant defaults on `Tournament` | everything | short ACCESS EXCLUSIVE on `Tournament`, no rewrite | drop both columns |
| `20270203120000_club_join_requests` | new empty table and enum | everything | foreign keys only | drop the table, then the type |

## Limits

- Followers of the main tournament do not follow the finals automatically.
- Sections of rounds exclude several games per pairing, FIDE mode, acceleration and online play.
- Cross-group games made by hand are not in a group's engine history.
- The help texts on stages and the wizard are up to date in German and English only.
