# QA — Points before the round in the arbiter pairing list

Arbiter report: *"In der Paarungsliste sollten die aktuellen Punkte stehen,
spätestens wenn man in manuelle Paarungen oder manuelle Änderungen geht. Sonst
ist es zu umständlich, manuell zu losen."*

Feature: the dashboard pairings tab shows the points each player takes **into**
the round on show (= standings score after round n-1, same figure as the
public pairings page's `· 2.5`), right after the rating: `Name (2100) · 2.5`.
Team views show each team's match points next to the team name. Round 1 shows
nothing (everyone is on 0). Knockout and placement brackets show nothing.

Data path: `GET /api/tournaments/[id]/rounds/[n]` adds `scoresBefore`
(playerId → points, individual list systems) or `teamScoresBefore`
(teamId → match points, team list systems) via
`src/lib/pairing/scores-before.ts` (reuses `scoresGoingIntoRound` /
`calculateTeamStandings`). The views keep them per round in their own state,
so the POST / PATCH / regenerate / swap-colors responses that replace the
round data never drop them; a result or pairing save in round k drops the
cached points of rounds > k so they reload.

> Legend per cell: `[x]` exercised by an automated test in this PR (method
> noted); `[r]` verified by code review; `[ ]` **deferred** to a pre-merge
> manual visual pass (reason noted).

## Surfaces under test

1. Pairings tab, read mode (`PairingsTable`, incl. WAM group tables): white
   seat, black seat, bye row.
2. Manual pairing editor (edit mode / "Manuell paaren"): white seat, black
   seat, bye picker list, "add player" panel.
3. Team pairings tab (`SWISS_TEAM`, `RR_TEAM`): match title "Match 1: A · 4 vs B · 3".
4. `GET /api/tournaments/[id]/rounds/[n]` payload.

## Test matrix

Viewports ≥375 / 768 / 1280; spot-check DE + EN, `ar` (RTL), `zh` (CJK).

### Roles

- [r] ARBITER owner, collaborators, ADMIN / SUPER_ADMIN — same GET, same UI
- [r] Foreign ARBITER (read-only) — read mode shows the points too (`requireTournamentReadAccess` on the GET)
- [r] Anonymous / PLAYER — no access to the dashboard tab (unchanged); the public pairings page already shows points

### Tournament types (all seven)

- [x] `SWISS` — player points — *route test + e2e api spec*
- [x] `ROUND_ROBIN` — player points — *route test*
- [x] `WAM` — player points (grouped tables) — *route test; grouped rendering passes `scoresBefore` `[r]`*
- [x] `SWISS_TEAM` — team match points — *route test + `scoresBeforeKind` unit test*
- [x] `RR_TEAM` — team match points — *unit test*
- [x] `KNOCKOUT` — nothing computed or shown (bracket view; score meaningless) — *route test*
- [x] `KNOCKOUT_TEAM` — nothing computed or shown — *route test*
- [x] Multi-stage: the round's stage system decides (SWISS → KNOCKOUT bracket rounds get nothing; `PLACEMENT_BRACKET` gets nothing) — *route test + unit test*

### Values

- [x] Round 1 → empty map, no standings computation — *unit test + e2e*
- [x] Round n → standings score after n-1 (byes, forfeits, points systems as in the standings table) — *unit test (delegates to `calculateStandings`) + e2e*
- [x] Whole points render without decimals (`3`), halves as `2.5` (`formatScore`, same as the standings table) — *component test*
- [x] Standings failure → round payload still 200, no points — *route test*

### UI

- [x] Read mode: white, black and bye-row points — *component render test*
- [x] Edit mode: white seat, black seat, bye picker — *source-scan test*
- [x] Add-player panel lists points — *component render test*
- [x] Team view: home + away team match points — *source-scan test*
- [x] Points survive saving manual pairings / swap colors / regenerate (separate per-round state) — *source-scan test*
- [r] A result entered in round k reloads the points shown for rounds > k
- [x] `title` tooltip + screen-reader prefix ("Punkte vor dieser Runde"), decorative `·` `aria-hidden` — *component test*
- [ ] No overflow of the name cell at 375 px (point chip is `nowrap`) — *deferred: visual*
- [ ] RTL (`ar`) ordering of `(rating) · points` — *deferred: visual*
- [ ] axe (WCAG 2 A/AA) clean on the pairings tab — *deferred: Playwright follow-up*

### i18n

- [x] `pairing.scoreBeforeRound`, `pairing.matchPointsBeforeRound` in all 31 bundles — *`src/i18n/__tests__/translations.test.ts`*
- [x] DE + EN hand-authored — *component test*

## Verification log

| Area | File |
| --- | --- |
| Kind per system + loader | `src/lib/pairing/__tests__/scores-before.test.ts` |
| Round GET payload | `src/app/api/tournaments/[id]/rounds/[roundNumber]/__tests__/get-round-scores-before.test.ts` |
| UI rendering + wiring | `src/components/pairing/__tests__/scores-before-display.test.tsx` |
| End-to-end GET payload (not run in this PR) | `e2e/tests/api/arbiter-round/pairing-scores-before.spec.ts` |
