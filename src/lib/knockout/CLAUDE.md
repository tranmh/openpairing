# src/lib/knockout

KO bracket logic for `KNOCKOUT` and `KNOCKOUT_TEAM`. Single- and double-elimination share seeding; double-elim adds winner/loser bracket bookkeeping and grand-final dispatch.

## Files

- `bracket.ts`, `seeding.ts` — bracket generation, seeding (shared by single + double elim)
- `advancement.ts` — winner/loser bracket advancement (double-elim only)
- `round-dispatch.ts` — round/match dispatch including `planGrandFinalAdvancement` for grand-final variants
- `round-label.ts` — round naming (Quarterfinal, Semifinal, Final, GF1, GF Reset, …)
- `placement-bracket.ts` — placement bracket (nobody eliminated, every place 1..N decided via the win/loss-sequence-as-place bijection); used by `stages/` for `PLACEMENT_BRACKET`
- `placement-label.ts` — renders a `PlacementLabel` (final / thirdPlace / placeMatch / placeSingle / placeRange) into a translated string
- `ranking.ts` — final ranking after the bracket completes
- `ko-calculator.ts` — KO-specific scoring/standings (loads the rounds; the ranking itself is `bracket-ranking.ts`, shared with the knockout stage engine)
- `bracket-ranking.ts` — standings of a bracket from every bracket round (third place, loser bracket, grand final), entrants still in at rank 1; `matchOutcomes` also backs the later-round guard `src/lib/results/ko-later-round.ts`
- `manual-resolutions.ts`, `match-status.ts` — manual overrides + status tracking
- `tiebreak-chain.ts`, `tiebreak-policy.ts`, `tiebreak-round.ts` — KO tiebreak logic (Armageddon, blitz, etc.)
- `match-view.ts` (the one view model of tree, table and list), `diagram-layout.ts` (boxes and lines), `load-public-bracket.ts` (the public page's read) — docs/plans/knockout-live-tree.md
- Double elimination (docs/plans/double-elimination.md): `split-start.ts` (who starts below) + `load-start-split.ts`, `double-elim-view.ts` (the rounds to come, planned by the generator's planner) + `double-elim-layout.ts` (its drawing), `parallel-rounds.ts` (rounds of both brackets played together) + `load-round-beside.ts`
- `team-knockout.ts` — team-KO specific logic (single-elim only — see below)
- `team-tiebreak.ts` — a level team match (D3.5): `aggregateTeamAcrossTiebreakChain` (the chain's scores anchored on the classical game 1), `berlinCount` (board 1 = board count … last board = 1; the suggestion of KO_MATCH_TIED), `teamUnplayedTiedSlots` (neither team played → the arbiter decides), `teamTiebreakGames` (the tiebreak team matches of a stage)

## Grand-final variant (user-configurable per tournament)

Controlled by `tournament.koGrandFinalMode` (Prisma enum `KoGrandFinalMode`, default NULL → `SINGLE_FINAL` for backward compat):

- **`SINGLE_FINAL`** (default): GF1 winner is champion regardless of bracket origin. Faster; WB player gets no advantage for arriving undefeated.
- **`BRACKET_RESET`**: if the LB player wins GF1, a `GRAND_FINAL_RESET` round is scheduled; its winner takes the title. Classical chess/esports double-elim convention.

Tied GF1 / tied reset surfaces as a 400 with i18n key `koMatchTiedNeedsResolution` (cascading the W/L tiebreak chain into the GF itself is a follow-up).

**Scope rule**: any feature touching `DOUBLE_ELIMINATION` must work end-to-end for *both* GF modes. Treat `KNOCKOUT` as three live configurations: single-elim, double-elim + SINGLE_FINAL, double-elim + BRACKET_RESET.

## Withdrawn entrants and changed results

- **Withdrawn = walkover.** A player (team) withdrawn after a round is not paired in the next bracket round: their slot stays empty and the opponent advances by a bye. Single and double elimination (winner and loser bracket) and `KNOCKOUT_TEAM` alike; a semi-final loser who withdrew means no third-place match. A round already paired is not rewritten: there the arbiter scores the forfeit.
- **The end of a bracket (F-A7).** A bracket round of byes only (every opponent in it withdrew) is created COMPLETED — nobody can enter a result in it (`isByeOnlyBracketRound`, `round-generation/plan.ts`). A finalist (single elimination, `KNOCKOUT_TEAM`) or grand-final participant (both modes; before the grand final or before the reset) who withdrew loses by walkover: the bracket is decided, no final / reset is paired. The ranking (`bracket-ranking.ts`, `withdrawn`) puts a withdrawn player still in, whose next round was never paired, behind the players still in (single elimination: the band of that round; double elimination: right after them); a withdrawn player in an open match stays in. Both finalists withdrawn: nobody takes the title, they share rank 1. A pipeline stage decided this way counts as complete (`Stage.status`, `knockout-stage.ts`).
- **A level match with a withdrawn player is a walkover** (`withdrawnTieWalkovers`): the other side advances, no tiebreak game is paired with a withdrawn player (single / double elimination, third-place match, `KNOCKOUT_TEAM`). A tiebreak sub-round already paired stays; there the arbiter scores the forfeit.
- **The third-place match does not depend on the final.** A finalist who withdrew right after the semi-finals means no final, but with `koThirdPlaceMatch` and both semi-final losers active the third-place match is still paired (alone); the bracket is decided after it.
- **A double forfeit is no sporting tie** (`unplayedTiedSlots`): a level match whose games in the chain's latest round are all DOUBLE_FORFEIT gets no automatic tiebreak game, whatever the policy; the generator answers KO_MATCH_TIED for it and the arbiter picks who goes through. Not for an Armageddon game (a level Armageddon goes to black).
- **Loser bracket (double elimination) is the standard one** (`planDoubleElimRounds`): while the loser bracket has more survivors than fresh droppers the survivors play each other and the droppers wait in a bye row (`loserBracketHistory`: a bye row before a player's first loser-bracket game is waiting, not a rest); so the winner-bracket final's loser meets the last loser-bracket survivor in the loser-bracket final. A bracket paired before this rule continues from its stored rounds. `Tournament.koDropTogether` (new tournaments only; existing rows keep false) fixes which lower round the losers of an upper round drop into: all of them the same one.
- **A decided match keeps its winner once a later round holds its players.** Result PATCH, submission approval, dispute resolution and another tied-match pick that would flip it answer the explained block `KO_RESULT_LATER_ROUND` (`src/lib/results/ko-later-round.ts`; way out: delete the later rounds, latest first). Corrections that keep the winner stay free. In a double elimination the arbiter's own entry answers `KO_RESULT_RECALCULATE` instead: accepted, both brackets are recalculated (`results/ko-recalculate.ts`).
- **Double elimination self-heals a deleted loser round:** when the loser bracket is a round behind, the next POST pairs only the missing loser round.

## Automatic tiebreak and next round (individual knockout)

- After every result `syncKoTiebreaks` (`pairing/round-generation/ko-tiebreak-auto.ts`) creates the tiebreak game of a level match, or removes an unplayed one no longer needed. Policy MANUAL and team knockouts: not automatic. Any new writer of knockout results must call it.
- The next bracket round is created only when the arbiter confirms it. A corrected winner is swapped into the next match while that has no result (`results/ko-later-round.ts`).
- Board numbers: `pairing/boards.ts`, applied by `round-generation/seat-plan.ts`; all games of a match share the board.

## `KNOCKOUT_TEAM` third place and level matches (D3.5)

- `koThirdPlaceMatch` works for teams as for players: the THIRD_PLACE round is created with the final (generator `round-generation/knockout-team.ts`, stage engine `stages/engines/knockout-stage.ts`).
- A level team match follows `koTiebreakPolicy` on the existing tiebreak model (`koTiebreakStage`, `koParentRoundNumber`, `TeamPairing.koBracketSlot` / `koMatchNumber`): RAPID / BLITZ = two team matches on every board, unchanged lineups, home and away reversed; ARMAGEDDON = one game on board 1 (`boardCount 1`, the first-named team White), a draw → the away team; MANUAL = KO_MATCH_TIED with `berlin` per match (shown in the tied-match dialog, never applied). An automatic Berlin count would need a new policy value (not built).
- Rounds made by hand: the continuation check (`round-generation/ko-continuation.ts` → `summarizeChain`) decides a chain with `advanceEntrants`, as the generators do (a chain ending in an Armageddon: a level match goes to Black / the away team).
- The team pairing editor on a tiebreak sub-round (`team/manual-pairings.ts`: `tiebreakSlotOf`, `tiebreakGameRows`) only places the two teams of a classical match (`koTiebreakPairNotInMatch`), in the round's tiebreak shape (two matches on every board, or the Armageddon board).

## `KNOCKOUT_TEAM` is single-elim only

`KNOCKOUT_TEAM` + `DOUBLE_ELIMINATION` is refused at create, in the settings and by a type conversion (`src/lib/team/system-options.ts`, the tournament schema's superRefine); the forms offer single elimination only. A tournament stored with it before meets the explained block `KO_TEAM_DOUBLE_ELIMINATION` (class ii, way out: the settings) at generation, by hand too, and in the readiness answer. When scoping any "all seven tournament types" sweep, team KO covers single-elim only.

## Commands

```bash
npx vitest run src/lib/knockout
```
