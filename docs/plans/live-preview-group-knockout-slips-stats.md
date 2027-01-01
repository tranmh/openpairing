# Live stage preview, knockout in groups, table slips, player statistics

Goal: the arbiter names only who goes on; everybody sees at any time who is where in the next stage; WAM groups can play a knockout; every table gets a slip; every name leads to the player's statistics.

1. **Stages.** A place no rule names is out: no `gap` problem, no warning; `overlap` still blocks. While the stage runs, `lib/follow-up/live.ts` ranks it as the closing would and yields per final the provisional field. Shown (greyed, "provisional") on the final's bracket / groups pages and as a mark per row in the source's standings, dashboard and public. Nothing is written before the transfer.
2. **Double elimination.** All losers of one upper round enter the lower bracket in the same lower round: a group (first LOSER round = its upper round) enters whole, those beyond the survivors play each other, an odd one rests. `Tournament.koDropTogether`: true for new tournaments, false (migration) for every tournament that already has bracket rounds: running events keep their schedule.
3. **WAM.** `Tournament.wamGameForm` (`ROUND_ROBIN` default, `KNOCKOUT`). Knockout: one single-elimination bracket with a block of slots per group, stopped after the groups' finals, so the existing advancement, tiebreak, match and drawing code serves it. The round count is derived, no longer asked.
4. **Round robin.** Any number of cycles from 1; total rounds shown; crosstable (page, print, public) with empty cells before round 1.
5. **Table slips.** Third view of `/print/[id]`: one strip per match, dotted cut line, one result line per game with colour squares (outline / filled: black and white only). The "game protocols" report is a notation sheet, not a slip: unchanged.
6. **Player statistics.** `lib/player-card.ts` over all linked stages (`TournamentFollowUp.entrants`), public route behind the public-players gate; every name is a button.

Migration: additive columns with defaults; one UPDATE (`koDropTogether = false` where bracket rounds exist). Rollback: drop the columns. Lock: short ACCESS EXCLUSIVE on `tournaments` (no rewrite).
