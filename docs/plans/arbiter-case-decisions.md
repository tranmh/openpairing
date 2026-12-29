# Arbiter-case decisions

## What this is

A test campaign from the arbiter's point of view (the `*.arbiter-cases.test.ts` files, commits `d56a5444`, `27f1704c`, `ec82a7ef`) left questions that needed a product decision. The owner asked for the decisions to be made "with reasoning and FIDE research and what is common and understandable by player and arbiter". This document records them, for arbiters and maintainers.

- Date: 2026-12-15. Branch: `test/arbiter-5000-cases`.
- Eight topic groups (D1–D8) decided and implemented; an integration pass then reconciled their changes (section "Integration pass").
- Order of reasons for each decision: the rule in force (FIDE Handbook, DSB Wertungsordnung, TRF16), then common practice, then what a player and an arbiter understand without explanation. Where the rule leaves it to the regulations, an existing setting is preferred to a new one. Nothing here needed a Prisma migration; decisions that would need one are listed as "decided, not implemented".
- "From memory, unverified" marks a claim no source was read for. It is kept as such; such claims did not decide anything on their own.
- Stored rows are never rewritten. A decision may change a recalculated table (standings, tiebreaks, prize list, statistics, preview) and the pairing of rounds generated from now on, never a stored pairing.

Sources read (2026-12-15):

- FIDE C.07 Tie-Break Regulations (from 1 March 2026): https://handbook.fide.com/chapter/TieBreakRegulations032026
- FIDE B.02 Rating Regulations (from 1 March 2024): https://handbook.fide.com/chapter/B022024
- FIDE C.04.1 Basic rules for Swiss systems: https://handbook.fide.com/chapter/C0401202507
- FIDE C.04.2 General handling rules (from 1 February 2026): https://handbook.fide.com/chapter/GeneralHandlingRulesForSwissTournaments202602
- FIDE C.04.3 Dutch system (from 1 February 2026): https://handbook.fide.com/chapter/C0403202602
- FIDE C.04.6 Swiss team pairing system (2026-02): https://handbook.fide.com/chapter/SwissTeamPairingSystem202602
- FIDE C.04.7 Accelerated systems (Baku, from 1 February 2026): https://handbook.fide.com/chapter/C0407202602
- FIDE C.05 Annex 1 (Berger tables): https://handbook.fide.com/chapter/C05Annex1 (quoted through a search result)
- TRF16 (C.04 Annex 2): https://www.fide.com/FIDE/handbook/C04Annex2_TRF16.pdf
- FIDE Laws of Chess E.01 (2023): https://handbook.fide.com/chapter/E012023
- FIDE Olympiad Pairing Rules 2022: https://handbook.fide.com/chapter/OlympiadPairingRules2022
- FIDE World Cup 2025 Regulations: https://handbook.fide.com/files/handbook/WorldCup2025Regulations.pdf
- DSB Wertungsordnung (valid from 8 June 2026): https://www.schachbund.de/wertungsordnung.html, sections 3.4, 4.2 and Anhang 1.2
- SchachBLeV Turnierordnung (18.04.2026): https://www.schachbundesliga.de/sites/default/files/downloads/2026/SchachBLeV%20Turnierordnung%20Stand%2018042026.pdf
- Hort system: https://de.wikipedia.org/wiki/Hort-System and the SwissChess Hort-Rechner, https://swiss-chess.de/manual_dt/html_htxhortrechner.html
- bbpPairings source (trf.cpp, common.h, dutch.cpp); the bundled bbpPairings and JaVaFo binaries were run on TRF files written by this software. No JaVaFo documentation was found online; what is said about JaVaFo comes from running it.

## Summary

| Topic | Decision | Source | Status |
|---|---|---|---|
| D1.1 Performance rating | TPR = ARO + dp from B.02 Table 8.1.1 (75 % → +193, 100 % → +800) | C.07 art. 10, B.02 8.1 | implemented |
| D1.2 Direct encounter | Ranks tied players only if all met; Swiss 6.3 refinement; value = players ranked behind | C.07 art. 6 | implemented |
| D1.3 Unplayed rounds in Buchholz / SB | Dummy opponent with own score, capped; schedule forfeits are games | C.07 art. 15–16 | implemented |
| D1.4 Team DE after a withdrawal | DE counts only what the standings count | C.07 art. 6.1 | implemented |
| D1.5 Points added by the arbiter | Count once in the progressive score, after the last round | C.07 art. 7.5, 8.1 | implemented |
| D1.6 Forfeited team match in Buchholz | Unplayed round for both teams (Swiss); a match in a round robin | C.07 art. 15.2, 16 | implemented |
| D2.1 Forfeits in the engine input | Not a game: no colour, may meet again, no later bye for the winner | C.04.2 art. 3.4 / 3.5, TRF16 | implemented |
| D2.2 Engine answer missing several players | At most one pairing bye; otherwise ENGINE_FAILED | C.04.1 art. 3, TRF16 | implemented |
| D2.3 Baku acceleration | Exactly C.04.7: GA = half rounded up to even, 1 then ½ virtual point | C.04.7 | implemented |
| D2.4 TRF bye codes | `U` for the pairing bye, `F` requested / late entrant, `H` / `Z` | TRF16 col. 99 | implemented |
| D2.5 Names without Latin letters | Listed as missing "Name" in the FIDE pre-export check | TRF16 name field | implemented |
| D3.1 0–0 team match | Lost by both teams | SchachBLeV TO 16.2 | implemented |
| D3.2 Manual team order with a team missing | Refused, naming the team | C.04.6 art. 1.1.2 | implemented |
| D3.3 Seating order and team byes | Bye counted as its match points say | C.04.6 art. 1.4 | implemented |
| D3.4 Same player on two boards | Refused with its own message | — | implemented |
| D3.5 KO_TEAM third place / tiebreak options | Third-place team match; a level match follows the KO tiebreak policy (team matches on every board / board-1 Armageddon) or the arbiter decides, Berlin count shown | DSB TO H-4.5.3, H-4.8, F-3.1.6.5; FIDE WWTC 2021 art. 4.2.1.2.5 | implemented |
| D3.6 Short team's bye | Full board count | Olympiad rules 4.3 | left as is |
| D3.7 Engine team rating | Average of the players the lineup seats | C.04.6 art. 1.1.2 | implemented |
| D4.1 Bye in the pairing editor | Tournament's pairing-bye points | C.04.1 art. 3 | implemented |
| D4.2 Double elimination loser bracket | Standard bracket (minor / major rounds) | common practice | implemented |
| D4.3 Withdrawn player in a level KO match | Walkover, no tiebreak game | C.04.2 art. 3.2 | implemented |
| D4.4 Double forfeit in a KO match | Arbiter decides; no tiebreak game | Laws E.01 art. 6.7 | implemented |
| D4.5 Colour swap | By the round's own system; 404 for a deleted tournament | — | implemented |
| D4.6 Withdrawn player's requested bye | No row after the withdrawal | C.04.2 art. 3.2 | implemented |
| D4.7 `rrMode` on other types | Ignored outside round robins | — | implemented |
| D4.8 Bracket view keys | A row without a slot is its own match | — | implemented |
| D4.9 Third-place match after a finalist withdraws | Still paired | World Cup 2025 regulations | implemented |
| D5.1 End date before start date | Refused in the form; import drops the end date with a warning | — | implemented |
| D5.2 Date strings | Real calendar dates only (ISO) | — | implemented |
| D5.3 Rating upper bound | 0..4000 | TRF16 4-digit field | implemented |
| D5.4 Bye points | 0, ½ or 1 | C.04.1 art. 3, TRF16 | implemented |
| D5.5 Small field rules | Slug, IDN email, schedule offset, club number, WAM group label | — | implemented |
| D5.6 School grade spellings | Common German / English spellings read | — | implemented |
| D5.7 Name order | German collation | DIN 5007-1 (unverified) | implemented |
| D5.8 Transliteration in slugs | ä → ae, ß → ss, … for new slugs and the arbiter key | — | implemented |
| D5.9 Statistics | Everybody on the list; sex codes M / F / m / w … | — | implemented |
| D6.1 Hort / equal split | Players on equal points share | Hort system | implemented |
| D6.2 Prize rounding | In cents, the odd cent to the higher place; setting WHOLE: whole units, the odd unit to the higher place | — | implemented |
| D6.3 Category + main prize | Category prizes, not split; "no double prizes" (default): the higher prize, equal → place prize | Announcement practice (grenke Open) | implemented |
| D6.4 First DWZ | ≥ 5 rated games and ≥ 0.5 points; Anhang 1.2.2 correction | Wertungsordnung 3.4 | implemented |
| D6.5 KO tiebreak games in the DWZ preview | Not rated | Wertungsordnung 4.2.2 / 4.2.4.4 | implemented (player page and standings) |
| D6.6 Rating-list search paging | Offset counts people | repo rule | implemented |
| D6.7 "Update ratings" with an empty list value | Never deletes a value | — | implemented |
| D6.8 CSV column guessing | German and English headers | — | implemented |
| D6.9 Academic titles in name matching | Ignored for matching only | — | implemented |
| D7.1 Backup with duplicate starting ranks | Per-row key; old ambiguous file refused | — | implemented |
| D7.2 Old backup without tournament id | "Own" only if name, type and start date match | — | implemented |
| D7.3 Exclusions dialog and players' requests | Requests are approved / rejected, never deleted | C.04.2 art. 3.3, 4.1 | implemented |
| D7.4 Hall-screen ticker | Only games between two players | C.04.1 art. 3 | implemented |
| D7.5 Push on pairing change | Board, colour or opponent only | C.04.2 art. 4.4 | implemented |
| D7.6 Deleting round 1 with a placeholder left | Tournament back to SETUP | — | implemented |
| D7.7 Dispute on a completed round | Round status follows | C.04.2 art. 4.3 | implemented |
| D7.8 Round with a bye and an empty write | Stays PAIRED | C.04.1 art. 3 | implemented |
| D8.1 Colours of a converted round robin | Dutch colour allocation | C.04.3 art. 5.2 | implemented |
| D8.2 Forfeits / byes in that history | No colour; met; who had the free round | C.04.1, C.04.2 art. 3.4 / 3.5 | implemented |
| D8.3 Triple / quadruple round robins | Reverse the last two rounds of every cycle but the last | C.05 Annex 1 | implemented |
| D8.4 "Not yet met" from scratch | Known limit (one round more for 11, 13, 14) | C.05 Annex 1 | left as is |
| D8.5 Finished tournament and a result correction | Stays finished | — | implemented |
| D8.6 TRF both players lost | DOUBLE_FORFEIT with a warning | TRF16 | implemented |
| D8.7 Round-robin detection on TRF import | 092 line, else the games | TRF16 "092" | implemented |
| D8.8 Missed-round byes, KO bye slot, WAM after round n | One row per round; kept; round passed | — | implemented / left / implemented |
| D8.9 Two byes in one SWT round | Second full-point bye refused | C.04.1, TRF16 `U` | implemented |

## D1 — Tie-breaks (FIDE C.07)

### D1.1 Performance rating

- Question: TPR was ARO + 400·(2p − 1), capped at ±400. 3/4 against 1800s gave 2000; FIDE gives 1993.
- Decision: TPR = ARO + dp. ARO is the average rating of the opponents played over the board, rounded (0.5 up). dp comes from B.02 Table 8.1.1 with p rounded to .01: 75 % → +193, 100 % → +800, 0 % → −800. Forfeits and byes do not count. APRO is the rounded average of the opponents' TPRs.
- Rule / source: C.07 art. 10.1 (ARO "rounded to the nearest whole number (0.5 rounded up)"), art. 10.2 (TPR = ARO + the rating difference from the table of the Rating Regulations), art. 15.2 (forfeits stay unplayed in rating-based tiebreaks); B.02 art. 8.1, Table 8.1.1 ("For a zero or 1.0 score dp is necessarily indeterminate but is shown notionally as 800").
- Common practice: Swiss-Manager and the FIDE rating calculator use Table 8.1.1 with ±800 (from memory, unverified for Swiss-Manager).
- Why: the rule names the table. The linear formula differs by up to 7 points mid-range and by 400 at 100 %. Both B.02 tables are now transcribed verbatim (`src/lib/fide/fide-tables.ts`); the old 8.1.1 copy differed by up to 87 points near 0 % / 100 %, the old 8.1.2 copy drifted for D ≥ 207 (RISK-016).
- Effect: recalculated tables only. The PERFORMANCE and APRO columns change; the player cards' performance, the Elo preview and the FIDE rating report change where p is not 0.5 or D ≥ 207 (often ±1 point). Nothing stored changes.
- Status: implemented.

### D1.2 Direct encounter when not all tied players met

- Question: DE summed whatever games existed between the tied players. A beat B, C met neither; A still stood ahead of C.
- Decision: DE ranks tied players by their games against each other only if every pair met. In a Swiss event, if not all met, a player is ranked first only when no missing game could catch them, then the next place the same way; the rest stay tied. In a round robin with missing games, nobody is separated. The column shows the number of tied players ranked behind (0 = not separated). Teams use match points, then game points, restarting with each subset.
- Rule / source: C.07 art. 6.1 (scores of the encounters; forfeits out unless pairings were pre-determined; a pair that met more than once adds the average), 6.2 ("If all tied participants have met each other"), 6.3 (Swiss only); art. 13.3 for teams.
- Common practice: Swiss-Manager and Vega apply DE only to a group in which all have met (from memory, unverified).
- Why: a sum over incomplete meetings rewards whoever happened to play the others. The recursive rule cannot be one points total, so the value is a rank; higher still sorts first.
- Effect: the DE column changes from points to ranks in every recalculated table. The order changes only where DE met a group that had not all met, or a team group of three or more.
- Status: implemented. The help texts now describe the rank (integration pass, B1).

### D1.3 Unplayed rounds in Buchholz and Sonneborn-Berger

- Question: every unplayed round was a virtual opponent with the player's own final score, uncapped, drawn in SB. Team Buchholz added 0 for a bye, team SB ½ × own match points (RISK-003). A 5-point leader with a round-1 bye got +5 Buchholz from it.
- Decision: in a Swiss round an unplayed round is a game against a dummy with the player's own score, capped at the scheduled opponent's adjusted score for a forfeit and at draw × rounds otherwise. The result against the dummy is the points awarded. For the opponents' tiebreaks, a requested bye followed only by voluntary unplayed rounds, or in the last round, counts as a draw. Buchholz Cut-1 cuts a voluntary unplayed round first. In a schedule (round robin, WAM group rounds) a forfeit counts as the game it was and the bye of an odd field adds nothing. Teams follow the same rule with match points. The setting "Unplayed As" stays: "FIDE rule" (the default, formerly labelled "Opponent Score"), "Own Score" (the former convention), "Fixed Value".
- Rule / source: C.07 art. 15.1, 15.2 ("In pre-determined pairings, forfeits are treated as regular games"), 16.1–16.4 (dummy with "the participant's own score", "shall not exceed" 16.4.1 / 16.4.2; for teams "points" means match and game points), 16.5.1 (lowest contribution cut), 16.6 (regulations may set other provisions). The old code cited "C.13.15.4", which is not the article in force.
- Common practice: Swiss-Manager implements the current FIDE unplayed-round rules; older tools used the virtual opponent of the 2009 rules (from memory, unverified).
- Why: the rule exists to stop the uncapped own-score inflation. Individual and team files must agree. The existing setting keeps the former convention available.
- Effect: recalculated tables change Buchholz (and cuts, variants) and SB wherever there are byes, forfeits, absences or late entries; the order can change. Tournaments set to "Own Score" or "Fixed Value" keep their Buchholz; their SB follows the FIDE rule.
- Status: implemented.

### D1.4 Team direct encounter after a withdrawn team's cutoff

- Question: team DE read stored match points of matches after a withdrawn team's cutoff, which the standings no longer credit.
- Decision: DE counts only what the standings count. A match not come to after the cutoff gives the withdrawn team 0; a forfeited Swiss match is no encounter.
- Rule / source: C.07 art. 6.1 sums the scores of the tournament; forfeits excluded except with pre-determined pairings (6.1.1 / 15.2).
- Why: one table must not credit points in one column that another column refuses.
- Effect: RR_TEAM tables with a withdrawn team: the DE column may change.
- Status: implemented.

### D1.5 Points added or deducted by the arbiter (`pointsAdd`)

- Question: the adjustment was added before round 1 of the progressive score, so +1 counted once per round.
- Decision: the adjustment changes the score column. In the progressive score it counts once, after the last round, so the last running score equals the score column. Buchholz and SB read the score column.
- Rule / source: C.07 is silent on penalties and added points. Art. 7.5 ("After each round a participant has a certain tournament score"; an adjustment belongs to no round), art. 8.1 and 9.1 and 16.4 name "the score".
- Common practice: Swiss-Manager has a manual points correction that changes the points column; its effect on the progressive score is from memory, unverified.
- Why: the arbiter adds 1 and sees +1.
- Effect: PROGRESSIVE_SCORE changes for players with `pointsAdd`.
- Status: implemented. The progress table was checked against this decision (integration pass, B4): left as is.

### D1.6 A forfeited team match counts as a real opponent (A16)

- Question: team Buchholz / SB counted a match one team did not come to as a played match. C wins 2–0 because D did not come; D still got C's 3 MP in its Buchholz.
- Decision: as for players. In a Swiss team round a match one team did not come to is an unplayed round for both (forfeit win / forfeit loss), each with a dummy capped by the scheduled opponent. In a team round robin the forfeited match counts as a match. Team DE leaves a forfeited Swiss match out.
- Rule / source: C.07 art. 15.2, 16.2.2 / 16.2.4, 16.4.1 and the 16.4 note.
- Effect: recalculated SWISS_TEAM tables with forfeited matches.
- Status: implemented.

## D2 — Swiss engine input and TRF

### D2.1 Forfeits reached the engines as played games (RISK-004)

- Question: a forfeit (or double forfeit, or "½–½ without play") was written into the engine TRF as `1` / `0` with colours. p1 wins against the absent p2; p1 "played white" and p1–p2 was barred.
- Decision: a game not played over the board is not a game for the pairing: no colour, the two may be paired again, and the forfeit winner does not get the pairing bye later. "½–½ without play" is written `0000 - H`. NOT_PLAYED still counts as a meeting (it cannot be told from a game still to be played).
- Rule / source: C.04.2 art. 3.4 ("Only played games or matches count in situations where the colour sequence is meaningful"), art. 3.5 (two participants who did not play "may be paired together in a future round"); C.04.1 art. 4 (no pairing bye after a round scored as a win without playing); TRF16 col. 99 (`+` forfeit win, `-` forfeit loss).
- Common practice: bbpPairings reads `+` / `-` with an opponent as not played, gives no colour and does not forbid the pair. Engine check: both engines pair two players whose only game was a forfeit again; after a played game they do not. One edge case (a 2-player file with only `H` rows) makes JaVaFo throw; it does not occur in a real tournament and would show the engine-failure block.
- Effect: in progress, the next Swiss round pairs by the rule. Stored rounds unchanged.
- Status: implemented. Team matches: see integration pass, B6.

### D2.2 Engine answer that leaves out several players

- Question: each active player missing from the engine's answer got a full-point bye.
- Decision: a round has at most one pairing bye. More than one missing active player (withdrawn players and requested byes not counted): the round is not created; the arbiter sees ENGINE_FAILED (pair by hand, try the other engine, settings).
- Rule / source: C.04.1 art. 3 (an odd number: one participant not paired); TRF16 `U` "At most once for round".
- Effect: none on stored rounds.
- Status: implemented.

### D2.3 Baku acceleration

- Question: the writer gave +0.5 to the top floor(n/2) through round ceil(R/2). 10 players, 9 rounds: FIDE gives players 1–6 one point in rounds 1–3 and ½ in rounds 4–5.
- Decision: C.04.7 exactly. GA = the first half of the round-1 participants rounded up to an even number, fixed after round 1; a late entrant ranked above the last GA player joins GA. Accelerated rounds = ⌈R/2⌉. GA gets 1 virtual point in the first ⌈accelerated/2⌉ of them and ½ in the rest. Virtual points count for pairing only. A player with a requested bye in round 1 is a participant.
- Rule / source: C.04.7 art. 1.2, 1.3.2 and note 2, 1.4.1–1.4.3, Example 1, art. 1.5.
- Common practice: the engines read the acceleration from the TRF (bbpPairings `250` / `XXA`, JaVaFo `XXA`), so the file must carry the exact values.
- Effect: stored rounds unchanged. In a running Baku tournament the next round pairs with the C.04.7 values; the TRF also writes the earlier rounds' virtual points with the new values, which can change floats in the next round but never a stored pairing.
- Status: implemented. Help text updated (B1). The FPC run "incl. BAKU" of 2026-07-29 used the old values and must be repeated (note in `docs/plans/fide-endorsement.md`).

### D2.4 TRF export of byes

- Question: every full-point bye was written `+` (the forfeit-win code).
- Decision: in the FIDE export, the pairing bye is `U`; a requested full-point bye and a late entrant's credited missed round are `F`; half and zero byes stay `H` / `Z`. If a round holds more than one unrequested full-point bye and the export cannot tell which one the system gave, all are `F`, never two `U`. The engine input keeps `+`.
- Rule / source: TRF16 col. 99 ("H half-point-bye", "F full-point-bye", "U pairing-allocated bye — At most once for round", "Z zero-point-bye").
- Common practice: JaVaFo's own sample writes `U` (fixture `src/lib/trf/__tests__/fixtures/real/javafo/javafo_sample2.trf`); a Lichess-derived fixture writes `+`. What Swiss-Manager / SwissChess write: from memory, unverified. Engine input stays `+` because bbpPairings bars a further pairing bye after `F` only under its 2025 rules; JaVaFo's handling of `F` vs `+` is unverified.
- Effect: only the exported file changes.
- Status: implemented. The backup-restore limitation is fixed (B7).

### D2.5 Names without Latin letters

- Question: "Иванов, Иван" was exported as a blank name without warning.
- Decision: no transliteration; the FIDE pre-export check lists such a player with the missing field "Name".
- Rule / source: TRF16 name field cols. 15–47. That FIDE requires a Latin name is from memory, unverified; a blank name is unusable either way.
- Status: implemented.

## D3 — Team match rules

### D3.1 A 0–0 team match

- Question: a match where nobody scored a board point counted as a draw (1 MP each under 2-1-0).
- Decision: a match is drawn only if both teams scored the same board points and more than zero; 0–0 is lost by both. One function (`teamMatchOutcome`) feeds standings, progress table, team tiebreaks, engine history and engine scores.
- Rule / source: SchachBLeV TO 16.2 (a match point for a draw needs half the board points) and 15.1 ("Tritt eine Mannschaft nicht an, verliert sie ihren Kampf mit 0:8"). C.04.6 and the Olympiad rules do not address it. The individual analogue (both lose) is from memory, unverified as a quote.
- Common practice: leagues score a double no-show as a loss for both; Swiss-Manager enters "-:-" with 0 for both (from memory, unverified).
- Effect: recalculated tables change only where a 0–0 match is stored.
- Status: implemented.

### D3.2 Manual team order with a team missing

- Decision: the sort route refuses an order that does not list every team exactly once (400 `MANUAL_TEAM_ORDER_INVALID`, naming the team). The pure sort puts an unlisted team last, never first.
- Rule / source: C.04.6 art. 1.1.2 (the competition rules describe how a TPN is assigned).
- Status: implemented.

### D3.3 Seating order counted every team bye as a win

- Decision: the seating order counts a team bye as the engine and standings do (its match points).
- Rule / source: C.04.6 art. 1.4 (a bye gets the draw value unless the regulations say otherwise).
- Effect: board order of team rounds generated from now on.
- Status: implemented.

### D3.4 The same player on two boards

- Decision: refused with its own message naming the player and the boards (`LINEUP_DUPLICATE_PLAYER`).
- Status: implemented.

### D3.5 KNOCKOUT_TEAM third place and tiebreak options

- Question: the forms offered a third-place match and tiebreak settings that the team generator never used.
- First decision (superseded): hide both; the arbiter decides a level match.
- Decision (built): team knockouts get the playoffs of the individual knockout, on the existing settings (no new column).
  - Third place: with `koThirdPlaceMatch`, the two semi-final losers play a team match in a THIRD_PLACE round created with the final. Its winner is 3rd, its loser 4th; without it both share 3rd. A withdrawn semi-final loser means no match (D4.8). A finalist withdrawn after the semi-finals: the third-place match is still paired, alone (D4.9). The knockout stage engine (`knockout-stage.ts`) now reads the setting for teams too.
  - A level team match follows `koTiebreakPolicy`:
    - RAPID / BLITZ (FIDE_FULL, BLITZ_ARMAGEDDON): a tiebreak sub-round of two team matches on every board, unchanged lineups, home and away reversed in match 2.
    - ARMAGEDDON: one game on board 1. The first-named team of the classical match is White; a draw goes to the other team (Black, draw odds).
    - MANUAL: KO_MATCH_TIED, and the arbiter picks. The answer carries the Berlin count (board 1 = board count … last board = 1, a draw shares the board's points), shown in the tied-match dialog as a suggestion only.
  - A level match neither team played (every board a double forfeit, or 0–0 without boards) gets no tiebreak match; the arbiter decides (D4.4 for teams). A level match with a withdrawn team is a walkover (D4.3).
  - The arbiter can always pick the winner of a level match (resolve-tied-match). A stored `koThirdPlaceMatch = true` is no longer rewritten to false; the forms, the wizard and the stage authoring show both options for team knockouts again.
  - Follow-up (I2):
    - Rounds made by hand: the continuation check (KO_MANUAL_LAYOUT, `ko-continuation.ts`) decides a chain the way the generators do (`advanceEntrants`): a chain ending in a completed Armageddon gives a level match to Black (the away team / player), for teams and individuals. The team chain is aggregated by the generator's own `aggregateTeamAcrossTiebreakChain`. A pick stored on the Armageddon round does not overturn it (the generators apply picks to tied matches only).
    - Team pairing editor on a tiebreak sub-round: a placed match must be between the two teams of a match of the classical round (400 `koTiebreakPairNotInMatch`, the individual editor's rule). It keeps that match's slot and is written in the round's tiebreak shape (rapid / blitz: two matches on every board; Armageddon: board 1 only, the placed home team White), whatever `koGamesPerMatch` and `boardCount` say.
    - Result entry after a tiebreak exists behaves as for individuals (same code): a correction of the classical match that changes who went through while a later round holds a team is KO_RESULT_LATER_ROUND; force-complete fills every open board (a team match is never decided early); KNOCKOUT_TEAM deletes like KNOCKOUT (one round, the latest). The kiosk's anonymous submit stays refused for team tournaments.
- Rule / source:
  - DSB Turnierordnung (2025-06-01), read: H-4.5.3 "Die im Halbfinale ausscheidenden Mannschaften spielen um den 3. Platz"; H-4.8 a level KO team match is decided by the Berliner Wertung (1. Brett = 4 … 4. Brett = 1 Punkt), then by blitz matches with unchanged lineups, details in the Ausschreibung; F-3.1.6.5 two blitz matches, colours drawn then alternating.
  - FIDE World Team Championship 2021 regulations, read: art. 4.2.1.2.5 — in a drawn knockout duel board points are not the tiebreak, blitz matches with colours reversed until decided. No third-place match there.
- Common practice: blitz / Armageddon team matches; a Berlin count decides in many German regulations.
- For players: "A drawn team match is replayed as rapid or blitz matches on all boards, then one Armageddon game on board 1 where a draw sends the Black team through — or, if the event says so, the arbiter decides, with the board-weighted count as a guide."
- Not built: applying the Berlin count automatically (it needs a new `KoTiebreakPolicy` value or a column); colours of the blitz matches drawn by lot (the classical home team starts at home).
- Status: implemented.

### D3.6 A short team's bye

- Decision: a team bye is worth the full board count (boards × `pointsForBye`) also for a short team.
- Rule / source: Olympiad Pairing Rules 2022 art. 4.3 ("1 matchpoint and 2 gamepoints"); C.04.6 art. 1.4.
- Status: left as is (already consistent), documented.

### D3.7 The engine's team rating

- Decision: the Swiss team engine averages the first boardCount members the lineup can seat (withdrawn players skipped). `getTeamAverageRating` (seeding before round 1, RR-team order) is unchanged.
- Rule / source: C.04.6 art. 1.1.2; Olympiad rules art. 3.1.1 ("its four highest-rated players").
- Effect: pairings of future Swiss team rounds where a team has a withdrawn player on its top boards.
- Status: implemented.

## D4 — Knockout and pairing editor

### D4.1 Bye made in the individual pairing editor

- Decision: a player left alone in the editor gets the tournament's pairing-bye points (1, ½ or 0), as when generated. In a knockout the bye row advances the player.
- Rule / source: C.04.1 art. 3 ("This number of points shall be the same for all pairing-allocated byes").
- Status: implemented.

### D4.2 Double elimination: the loser bracket

- Question: with 2 loser-bracket survivors, survivor 1 played the winner-bracket final's loser and survivor 2 got a bye; with 8 players and favourites winning, seed 4 ended 3rd.
- Decision: the standard bracket (minor and major loser rounds). The winner-bracket final's loser plays the last loser-bracket survivor. With 8 players and favourites winning, p3 is 3rd and p4 4th.
- Rule / source: no FIDE rule; standard structure ("Double-elimination tournament", Wikipedia).
- Effect: a bracket already past that point continues consistently; finished rankings unchanged.
- Status: implemented.

### D4.3 Withdrawn player in a level knockout match

- Decision: walkover: the other player advances, no tiebreak game. Both withdrawn: nobody advances from that match. A tiebreak round already paired is not rewritten.
- Rule / source: C.04.2 art. 3.2 ("will no longer be paired"); World Cup 2025 art. 3.5; Laws E.01 art. 6.7.1.
- Status: implemented.

### D4.4 Double forfeit in a knockout match

- Question: a match where neither player appeared counted 0–0 "level"; an automatic policy paired a tiebreak game between two absent players.
- Decision: nobody advances automatically and no tiebreak game is paired. Such a match always goes to the arbiter (KO_MATCH_TIED, the manual pick), whatever the policy. A played level match keeps its tiebreak. A double-forfeited Armageddon game still goes to black.
- Rule / source: Laws E.01 art. 6.7.1 and 6.7.2 (neither present: regulations or the arbiter).
- Status: implemented. The block now says that no game was played (B2).

### D4.5 Colour swap

- Decision: the round's own system decides (a bracket round is never swapped, team systems never); a missing tournament answers 404.
- Status: implemented.

### D4.6 Withdrawn players and requested-bye rows

- Decision: a withdrawn player gets no row in a round paired after the withdrawal, not even a requested bye. Applied in regenerate, "pair the rest", Swiss generation and the round made by hand.
- Rule / source: C.04.2 art. 3.2, 3.3.
- Status: implemented. A race remains (B8).

### D4.7 `rrMode` read before the tournament type

- Decision: `rrMode` counts only for ROUND_ROBIN and RR_TEAM.
- Status: implemented.

### D4.8 Bracket view keys

- Decision: a row without a bracket slot is a match of its own (`board:<n>`); slot matches use `slot:<n>`.
- Status: implemented.

### D4.9 Third-place match when a finalist withdraws

- Decision: with the third-place match on and both semi-final losers active, it is still paired (alone); then the bracket is decided.
- Rule / source: World Cup 2025 regulations treat the "Match for 3rd place" as a match of its own (art. 4.3.4, 4.8.1).
- Status: implemented.

## D5 — Validation and forms

### D5.1 End date before start date

- Decision: the form and the API refuse an end date before the start date (same day is valid). An import keeps the start date, drops the end date and warns (MISSING_DATE). A stored reversed range does not block an unrelated settings change.
- Rule / source: none in FIDE; consistency with the event form.
- Status: implemented.

### D5.2 Date strings

- Decision: a date field takes an ISO date (`YYYY-MM-DD`, optionally with time and zone); the day must exist. The registration birth date also takes a bare year.
- Rule / source: ISO 8601 / HTML date input (from memory, unverified).
- Status: implemented.

### D5.3 Rating upper bound

- Decision: ratings are whole numbers 0..4000 (0 = unrated).
- Rule / source: TRF16 "49 - 52 FIDE Rating" (four columns). The record of 2882 is from memory.
- Status: implemented.

### D5.4 Bye points

- Decision: a bye is worth 0, ½ or 1. A stored other value sent back unchanged keeps saving.
- Rule / source: C.04.1 art. 3; TRF16 bye codes H / F / U / Z.
- Common practice: Swiss-Manager and SwissChess offer 0 / ½ / 1 (from memory, unverified).
- Status: implemented.

### D5.5 Small field rules

- Decision: club number ≥ 0; a new or changed tournament slug is words joined by single hyphens (a stored slug sent back unchanged keeps saving); contact emails accept an internationalized domain (checked in punycode) but not a non-ASCII local part; schedule times accept an ISO offset; `rrMode` on a type without round-robin modes is accepted and ignored; a WAM group label is trimmed, blank = no group.
- Rule / source: none in FIDE; nodemailer source for IDN handling; RFC 5890 and ISO 8601 offsets from memory.
- Status: implemented, the event slug included.
- Slug details (decided when the event slug was built; one rule for the tournament and the event, `src/lib/validations/slug.ts`): spaces around a slug are trimmed, and a blank slug means none given — generated from the name on create (transliterated, D5.8), the stored one kept on edit (before, an event PUT with a blank slug generated a new one and moved the public URL). Uppercase is refused, not lowercased, so nobody gets a URL they did not see. A slug shaped like a record id (`c` + 24 letters / digits, Prisma `cuid()`) is refused: the public pages look up `publicSlug OR id`, so it could open another record. Digits only (`2026`) and UUID shapes are allowed: no id of this app has those shapes. Reserved words are the static routes beside a slug segment: `map` for a tournament (`/api/public/tournaments/map`), none for an event. An event may use a tournament's slug (other URL prefix); another event's slug answers 409 `slugAlreadyInUse` on the field. A stored slug sent back exactly as stored keeps saving whatever it looks like (case-sensitive: a case-only change is a change and meets the rule); public lookups use the stored text verbatim, so a legacy slug still resolves.
- Rule a player understands: "The web address of a tournament or event is words of small letters and digits joined by single hyphens; an address it already had keeps working."
- Effect on existing tournaments and events: none written; stored slugs are never rewritten (running or finished alike). Only a new or changed slug meets the rule. A tournament's new or changed slug can no longer be `map` or id-shaped, nor carry spaces around it (now trimmed).
- Arbiter profile slug (`User.publicSlug`, PATCH `/api/me/profile`, page `/public/arbiters/[slugOrId]`): the same shared field (trim, words joined by single hyphens, 3-80, no id shape — that page also resolves slug OR id; no reserved word, the segment has no static sibling), and a stored slug sent back exactly keeps saving (`profileUpdateInput`). The profile is a partial update: an absent slug is left alone, a blank or null slug removes it (the form sends an emptied field as null; the profile is then reached by its id). Effect: nothing stored changes.

### D5.6 School grade spellings

- Decision: "5", "5.", "5a", "5. Klasse", "Kl. 5", "Grade 5", ranges "3/4", "5-7" are read; ambiguous texts stay no grade.
- Status: implemented. Players stored with such a spelling now fall into their GRADE category.

### D5.7 Name order

- Decision: names compare with the German collator (ü next to u), code points as a tie-breaker. Stored starting ranks are not re-sorted; before round 1 the sort check may report "not sorted".
- Rule / source: DIN 5007-1 and the C.04.2 alphabetical order (both from memory, unverified).
- Status: implemented.

### D5.8 Transliteration in slugs and file names

- Decision: new slugs and file names transliterate (ä → ae, ß → ss, ø → o, ł → l, …). Stored slugs are never regenerated.
- Arbiter key (`ArbiterAlias.normalizedName`, `normalizeArbiterName`): the same transliteration (`transliterate` of `src/lib/slug.ts`). "Weiß" / "Weiss" and "Müller" / "Mueller" are one arbiter; "Muller" stays another (German practice: ü is ue, not u). Every other accent is dropped (é → e, č → c, ñ → n, İ / ı → i; ü → ue also in Turkish names, as in slugs). Letters of other scripts stay in the key, lowercased ("Иванов, Иван" → "иванов-иван"; accents U+0300–U+036F dropped there too, so й → и, ё → е, Greek tonos dropped); a name gets an empty key (no alias row) only without any letter or digit. Invisible format characters (zero-width space / joiners, soft hyphen, direction marks, BOM) are removed; every white space, comma, hyphen, apostrophe (' ’ ʼ) and other punctuation is one dash ("Meyer-Lansky" = "Meyer Lansky", "O’Brien" = "O'Brien"). Title prefixes are stripped as before (IA, FA, NA, FI, FT, GM … WCM, Dr / Dr.; only before a space); a title after the name is not. Name order is kept: "Müller, Hans" and "Hans Müller" are two keys — reordering would guess, and the arbiter claims both aliases. Particles stay ("von der Heide" → "von-der-heide").
- One sentence: an arbiter's name counts as the same person however umlauts, ß or accents are typed, but a different spelling of the letters (Muller vs Müller) or another name order stays a separate name.
- Stored keys: re-keyed by the data migration `20261215161000_arbiter_alias_transliterated_keys` (PL/pgSQL twin of the function, compared with it on every code point). Raw names are regrouped by their new key (rows merged, or a row split when its raw names now differ, e.g. old "gro" = "Groß" + "Gro"); claims are kept; a group that would join two different users' claims is left under its old keys and found by the old key (`legacyArbiterKey`, only for a row holding that exact raw name; an import checks that row before the row under the new key, so the name never lands in another user's row). Old `/public/arbiters/<old key>` links redirect to the new key; the JSON / feed routes answer for the old key. The old link is found by one indexed lookup of the current keys it can have become (`legacyKeyCandidates`: each a/o/u may gain an "e", each dash may become "ss" / "ss-", the end may gain "ss"; at most 512 keys), kept only if a raw name of the row had that old key; no table scan. Not found (404): old links of names with other lost letters (ø, ł, æ, đ, þ, …), and a stub the migration merged into a claimed row (the stub is gone; the profile has its own URL).
- Rule / source: German URL practice and DIN 5007-2 name spelling (from memory, unverified).
- Effect: tournaments are matched by `chiefArbiter` in the alias's raw names, so after the migration an arbiter's statistics and tournament list cover all spellings that now share a key; no tournament, running or finished, changes.
- Status: implemented.

### D5.9 Statistics

- Decision: every figure counts everybody on the list (withdrawn included); "active" counts the players still in. Sex: m / M / male / männlich → male; w / W / f / F / female / weiblich → female.
- Rule / source: TRF16 "Sex m/w"; FIDE IT3 counts who took part (from memory, unverified).
- Effect: the statistics report, the Excel statistics sheet and the IT3 "Titled Players" count change.
- Status: implemented.

## D6 — Prizes, DWZ preview, rating lists, CSV import

### D6.1 Hort system and equal split (RISK-013 / 014)

- Question: HORT paid like EQUAL_SPLIT, and both pooled only players with a full tiebreak tie. 500/300/200, b and c on 6 points: the code paid 300/200; Hort pays 275/225.
- Decision: players on equal points share. HORT: each gets half the prize of their own place plus an equal share of the other halves of the group's places. EQUAL_SPLIT: the group shares the sum equally. Players also tied on every tiebreak average their place halves. A group reaching past the last prize shares with every member; a place without a prize adds nothing. A bracket ranking (no scores) groups by shared rank. In a pipeline's final ranking, points pool only within one exit stage.
- Rule / source: no FIDE rule (C.07 leaves prize sharing to the regulations). Hort: de.wikipedia.org ("Jeder Spieler in den Geldpreisrängen erhält 50 % des für seinen Platz vorgesehenen Preisgelds"); SwissChess Hort-Rechner.
- Why: grouping by shared rank made both methods behave like NO_SPLIT in practice.
- Effect: computed on display. Every HORT (the default) or EQUAL_SPLIT tournament with point-equal players in the money shows different amounts; a reprint differs from an old printout.
- Status: implemented.

### D6.2 Rounding of prize shares

- Decision: amounts in cents, each share rounded down, the cents left over one each to the higher-placed players of the group; a group is paid exactly the sum of its prizes.
- Rule / source: none found (from memory, unverified).
- Status: implemented.
- Whole units (setting `Tournament.prizeRounding`: CENT, the default and the behaviour before, | WHOLE): with WHOLE every share is rounded down to the whole currency unit and the units left over go one each to the higher-placed players of the tied group — the cent rule one level up; a group is still paid exactly the sum of its prizes. A prize sum that is itself not whole (prizes 100.50 + 50): the cents beyond the last whole unit go to the highest-placed player of the group (2 tied: 75.50 / 75). A prize nobody shares, NO_SPLIT prizes and category prizes are paid as configured (rounding only touches shares). Player's rule: "Shared prizes are paid in whole euros; the euro left over goes to the better-placed player." No FIDE or DSB rule found; organisers round in practice (from memory, unverified). Status: implemented (migration `20261215154000_prize_categories_and_rounding`).

### D6.3 Category prize and main prize

- Decision (implemented): a category (`CategoryConfig`, AGE / AGE_MIN / RATING / GRADE, gender modifier — the same definition the category standings use) can carry prizes: `CategoryConfig.prizeAmounts`, the 1st, 2nd, … prize, highest first (a later prize higher than an earlier one is refused). Kept on the category row. The categories PUT writes its rows in place by identity (`src/lib/category/save-plan.ts`): the row id the form sends (a rename, a type change AGE → AGE_MIN or a reorder keeps the row and its prizes), else the stored row of the same type and name; a category sent without `prizeAmounts` keeps its row's prizes. A removed category is deleted with its prizes; the form warns when such a category is removed (`category.removedWithPrizes`). The categories PUT and the prizes PUT both lock the Tournament row first, so they run one after the other.
- Amounts (place and category prizes, one rule in `src/lib/validations/prize.ts`, API, MCP and form): 0 to 10,000,000 with at most 2 decimals; a third decimal is refused, not rounded (the amount is printed as typed); at most 100 prizes per list (places 1–100). The bound keeps the split's cent arithmetic exact. Amounts stored before the rule load and are paid as stored.
- Category prizes are never split: the k-th prize goes to the k-th player of the ranking the category takes (the tiebreaks decide; a player tied on everything keeps the ranking's order). Place prizes keep the configured split (Hort / equal / none).
- Setting `Tournament.prizeDoublePrizes`: NONE (default) | ALLOWED. NONE ("Keine Doppelpreise"): a player receives one prize, the higher one, compared on the amount actually received after the split and rounding (a Hort share of 25 vs a category prize of 50 → the category prize); on equal amounts the place prize. Category prizes are handed out from the highest amount down (equal amounts: the category listed first, then its 1st prize before its 2nd); each goes to the best-ranked eligible player who holds no category prize yet and whose place prize is lower. A player who takes a category prize over a place prize leaves the place ranking and the place prizes are paid again without them (the place prize passes down; a tie group can change: p4 leaving a 2-player Hort tie gives p3 the full prize), decided going down the place list from rank 1: at each player the highest open category prize they are eligible for is compared with their place prize as it stands then (players above decided, everyone below still on the list), and a decision is not revisited. Re-deciding until nothing changes has no answer in some Hort / equal-split ties (a lower player leaving changes the shares above and the choices cycle); the single pass down the list is what an arbiter does by hand and always gives one valid assignment. ALLOWED: every list independently (place prize plus any number of category prizes).
- Default NONE for every tournament, existing ones included (one DB default): an existing tournament has no category prize, so the rule has nothing to act on and nothing changes for it; the form shows the setting so an organiser who announced double prizes can switch.
- A category prize nobody eligible is left for is printed "not awarded" (empty category, everybody in it holds a higher prize, more prizes than players). Withdrawn players: the existing prize rule (whoever has a row in the ranking). Unrated players are in a RATING category below its bound (rating 0); a band with a lower bound of 1 (1–1799) keeps them out.
- Types: SWISS, ROUND_ROBIN, WAM, KNOCKOUT (by its bracket ranking) and individual pipelines (final ranking, or the current stage while running) award category prizes. SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM (and team pipelines) award none and the list says so: the ranking is of teams, which have no birth date, rating or sex; board prizes are a different prize, out of scope. Grouped stages (no overall ranking) award no category prize either, like place prizes. Not covered: a "club member" category (the category model has no club type).
- Rule / source: FIDE has no rule on prize distribution (C.07 / the handbook leave it to the tournament regulations; from memory, unverified). Common German practice, e.g. grenke Chess Open 2026 announcement (https://www.grenkechessopen.de/images/ausschreibung/2026/AussgrenkeChessOpen2026.pdf, read 2026-12-15): "Alle Preise sind garantiert. Keine Doppelpreise. … Die Hauptpreise im A-Open werden nach Hort-System verteilt. Sonder- und Ratingpreise … werden nicht geteilt." "The player receives the higher prize" is the usual reading of "Keine Doppelpreise" (from memory, unverified).
- Player's rule: "Each player gets one prize, the higher one; category prizes are not shared, the tiebreak decides."
- Effect: running and finished tournaments print exactly as before until a category prize or WHOLE is set (computed on display; a reprint after setting them differs). Prize list, portal prize table, form, backup (old backups restore as NONE / CENT / no category prize), test copy / duplicate (copied), MCP (`set_tournament_settings` prizes `categoryPrizes`).
- Split (`POST …/split`): each part keeps the categories, with their prize amounts, that take at least one of its players (in the original's order); a category nobody in the part belongs to is left out (empty standings, every prize "not awarded"), and with a split by category the part's own category too (everyone in the part is in it: it would repeat the part's ranking and place prizes). The amounts are copied as they are, like the place prizes already were: each part is a copy of the settings the arbiter then adjusts, nothing is divided by guess. Duplicate and the test copy (with and without rounds) copy every category with its prizes; the plain copy and the split now also copy the player's school grade (`klassenstufe`), which a GRADE category reads (before, a copied player lost it and fell out of every GRADE category). A type conversion never crosses the individual / team boundary (`tournament-conversion.ts`), so no conversion makes category prizes unawardable; the SWT update rewrites players, not categories (the prizes are recomputed on display). No event leaderboard or statistic sums prize money.
- Status: implemented (migration `20261215154000_prize_categories_and_rounding`).

### D6.4 First DWZ for an unrated player

- Question: 0/5 against 1500s gave a first DWZ of 788 (old floor 700 + Ri/8).
- Decision: a first DWZ needs at least 5 games against opponents with a DWZ and at least 0.5 points in them; 100 % adds a fictitious draw against the opponents' average; the iteration value is corrected per Anhang 1.2.2 (r = 0.08), so the lowest first DWZ is 1100.
- Rule / source: Wertungsordnung 3.4.1.1 ("mindestens 5 Gegner mit Wertungszahl … und in diesen Partien mindestens 0,5 Punkte"), 3.4.1.3, 3.4.4.2, Anhang 1.2.1 / 1.2.2; https://www.schachbund.de/wertungsordnung-3-berechnungsregeln-des-dwz-wertungssystems/articles/wertungsordnung-34-spieler-ohne-wertungszahl.html. FIDE B.02 for comparison: from memory, unverified.
- Not covered: the DSB iterates all first-DWZ players of a tournament together; the preview iterates one player. The 2026 Anhang 1.2.1 parameters for established players were not checked against the preview's E formula.
- Effect: preview only.
- Status: implemented. A notice for the 0-point case was added (B3).

### D6.5 Knockout tiebreak games in the DWZ preview (A20)

- Decision: tiebreak games at a faster time control are not rated: the preview leaves them out like the export.
- Rule / source: Wertungsordnung 4.2.2 (at least 90 minutes per player) and 4.2.4.4 (tiebreaks are a separate evaluation); https://www.schachbund.de/wertungsordnung-4-ergaenzende-bestimmungen/articles/wertungsordnung-42-turniervoraussetzungen.html. FIDE B.02 by time control: from memory, unverified.
- Status: implemented for the player page (D6) and the standings column (B5).

### D6.6 Rating-list search paging (RISK-015)

- Decision: `offset` counts people (merged rows); every person appears once across pages; an offset above 5000 answers empty with `offsetTooLarge`.
- Status: implemented.

### D6.7 "Update ratings" with a missing list value

- Decision: a missing value in the list never deletes what the tournament has (only a rating > 0 overwrites).
- Status: implemented.

### D6.8 CSV column guessing

- Decision: German and common English headers are recognised; "ELO" goes to the international rating, "DWZ" to the national; "Nachname" + "Vorname" are joined "Last, First".
- Status: implemented.

### D6.9 Academic titles in name matching

- Decision: titles (Dr., Prof., Dipl.-Ing., …) are ignored for name matching only; two different ids of one kind are never merged by name.
- Status: implemented.

## D7 — Backup, exclusions, kiosk, push, round status

### D7.1 Backup with two players of one starting rank

- Decision: a new backup of such a tournament writes a per-row key `refRank`; an old backup with duplicate ranks is refused with a 400 that says to take a new backup. Ordinary backups are written byte for byte as before.
- Status: implemented.

### D7.2 Old backup without tournament id

- Decision: an upload is this tournament's own only when name, type and start date match; otherwise RESTORE_OTHER_TOURNAMENT and no account links. A claim code another tournament holds is left empty, never a 500.
- Status: implemented.

### D7.3 Exclusions dialog and players' bye requests

- Decision: the arbiter's save replaces only the arbiter's rows. A player's request is never deleted: ticked = approved; unticked = rejected; a request that came in while the dialog was open stays pending.
- Rule / source: C.04.2 art. 3.3, 4.1 (who approves a requested bye is not in the FIDE text).
- Status: implemented.

### D7.4 Hall-screen ticker

- Decision: the "latest results" lists games between two players only.
- Rule / source: C.04.1 art. 3 (a bye has "no opponent, no colour").
- Status: implemented.

### D7.5 Push notifications

- Decision: a pairing change is a change of board, colour or opponent; an emptied round is a change; a rating or name correction alone sends nothing.
- Rule / source: C.04.2 art. 4.4.
- Status: implemented.

### D7.6 Deleting round 1 with a PENDING placeholder left

- Decision: no paired round left = SETUP; the placeholder (bye requests) is kept.
- Status: implemented.

### D7.7 Individual dispute on a completed round

- Decision: the round status follows the dispute's result (back to IN_PROGRESS when a game is open again, COMPLETED when the last open game is decided), as the team rule already did. This adds a fifth round-status rule (`disputeIndividualRoundStatus`).
- Rule / source: C.04.2 art. 4.3.
- Status: implemented.

### D7.8 A round with a bye and an empty write

- Decision: a round is in progress once a game between two players has a result; a bye does not count.
- Rule / source: C.04.1 art. 3.
- Status: implemented.

## D8 — Round robin, tournament status, imports

### D8.1 Colours in a converted round robin

- Decision: the Dutch colour allocation: grant both preferences; else the stronger (absolute, strong, mild; both absolute: the wider difference); else alternate from the last round with different colours; else the higher-placed entrant's preference. Only played games count. Deviation: art. 5.2.5 (initial colour by TPN parity) is replaced by "higher-placed gets White", reached only when neither has played.
- Rule / source: C.04.3 art. 5.2, 1.7.1–1.7.4.
- Status: implemented.

### D8.2 Forfeits and byes in that history

- Decision: a game not played gives no colour, but the pair counts as met. "Already had the free round": the pairing bye and every round won without playing; requested half / zero byes and a late entrant's zero byes do not count.
- Rule / source: C.04.2 art. 3.4, 3.5; C.04.1 (amended 1 July 2025: "or has already scored in one single round, without playing, as many points as rewarded for a win").
- Common practice: round-robin programs never re-pair a pair that has a result (from memory, unverified).
- Status: implemented (the provisional decision was overturned on the 2025 amendment).

### D8.3 Triple and quadruple round robins

- Decision: every cycle but the last plays its last two rounds in reverse order (4 players: the odd cycles). Single and double round robins unchanged.
- Rule / source: C.05 Annex 1 (reverse the last two rounds of the first cycle of a double round robin); no FIDE rule for three or four cycles.
- Common practice: Swiss-Manager repeats the table with colours reversed (from memory, unverified).
- Effect: only round robins created from now on with 3 or 4 cycles.
- Status: implemented.

### D8.4 "Not yet met" from scratch with 11 players

- Decision: left as a known limit (at most one round more, at most 2 byes for 11, 13, 14 entrants; used only after a mid-event conversion; every round editable).
- Status: left as is.

### D8.5 A finished tournament and a result correction

- Decision: finished stays finished. Only a round that is open again reopens it. A change of the schedule (round deleted, round count changed, conversion, import) still decides by the round count.
- Rule / source: none in FIDE; Swiss-Manager has no automatic "finished" status (from memory, unverified).
- Status: implemented.

### D8.6 TRF import: both players lost

- Decision: '0' / '0' is stored as DOUBLE_FORFEIT with a BOTH_LOST warning; a forfeit with '-' as colour takes the colour from the other row.
- Rule / source: TRF16 round fields.
- Status: implemented.

### D8.7 Round-robin detection on TRF import

- Decision: a 092 line decides; otherwise the games (everybody met everybody equally often). A round count that looks like a round robin without the games: SWISS with a FORMAT_GUESSED warning. The arbiter's choice always wins.
- Status: implemented.

### D8.8 Missed-round byes, knockout bye slot, WAM after round n

- Decision: a round named twice in one request is written once; the "place in a bye slot" offer stays gone after round 1 has a result; the WAM table "after round n" shows round n.
- Status: implemented / left as is / implemented.

### D8.9 Two byes in one SWT round

- Decision: every card against the bye dummy is checked; a second full-point bye in one round is refused as OPPONENT_MISMATCH; requested half / zero byes are accepted.
- Rule / source: C.04.1; TRF16 `U` "At most once for round".
- Status: implemented.

## Integration pass

### Characterization tests (what changed, and why)

- `round-delete.characterization.test.ts` (6 tests, 7 snapshot lines): `tx.round.count` now filters `status: { not: "PENDING" }`. D7.6.
- `reports-page-characterization.test.tsx`: statistics (nationally rated 5 → 6, male / female 0 → 3, national rating min / average / median with withdrawn players: D5.9); player cards' performance 1214 → 1218 (p = .75: Table 8.1.1 +193 instead of +189, D1.1); prize list 100 / 50 → 87.50 / 62.50 for two players on 1.5 points, and a pipeline's preliminary list 50 → 37.50 + 12.50 (Hort on equal points, D6.1); team rating report We 0.90 → 0.92, 0.10 → 0.08 and the Elo changes that follow (Table 8.1.2, D1.1).
- `excel-characterization.test.ts`: the same statistics changes (D5.9), the IT3 "Titled Players" count 3 → 4 (D5.9: withdrawn players counted), rating-report We / ΔR values (Table 8.1.2, D1.1), the file name with ß (D5.8). Every hash-only pin was decoded and compared old against new; no unexplained difference.
- `reports-wam-groups.test.tsx`: the plain WAM prize list now shares 87.50 / 62.50 (D6.1).
- `reports-pipeline-stage-scope.test.tsx`: the test harness gave every entry of a fake final ranking score 0, so under D6.1 everybody shared. The harness now gives one point less per place and the exit stage id. No code regression.

### Items

- B1 help texts: `tiebreak.descriptions.DIRECT_ENCOUNTER`, `tiebreak.descriptions.TEAM_DIRECT_ENCOUNTER`, `tiebreak.opponentScore` (now "FIDE rule (C.07 art. 16)"), `tiebreak.unplayedAsHelp`, `tournament.bakuNote` updated in all 31 locales.
- B2 double forfeit in a knockout: the KO_MATCH_TIED answer carries `tournamentApi.koMatchDoubleForfeit` ("no game was played; pick who advances") when an answered match was a double forfeit (single elimination, third place, both brackets of double elimination). New key in 31 locales.
- B3 first DWZ with 0 points: the player page shows `player.firstDwzNeedsPoints` ("No first DWZ: the DSB requires at least half a point …") for an unrated player with five or more rated games and no first DWZ (`firstDwzNeedsPoints`, `src/lib/dwz/calculator.ts`). New key in 31 locales.
- B4 progress table and `pointsAdd`: left as is. Each running score of the progress table is the standings score after that round, and the standings of every round include the adjustment (pinned by `progress.test.ts`, "each prefix equals the oracle"). The progressive score is a sum of running scores, so there the adjustment counts once. Both agree after the last round.
- B5 standings DWZ / Elo preview: rounds with a `koTiebreakStage` are left out of the preview (`src/lib/tiebreak/calculator.ts`, step 9); they still count in the score and tiebreaks. A20 closed.
- B6 Swiss team engine history: a match a team (or both) did not come to now reaches the engine as unplayed (`teamRoundsToPastGames` with the boards, `teamMatchUnplayed`): no colour, the teams may meet again; a 0–0 without boards is unplayed and lost by both (D3.1).
- B7 late entrant after a backup restore: the backup now carries `Pairing.createdAt` (players already carried theirs), so the TRF export still writes the late entrant's credited round as `F`. A backup taken before this change restores as before (fallback described in D2.4).
- B8 `entrants-check.ts` race: left open (below).
- B9 docs: `src/lib/CLAUDE.md` (five round-status rules), `CODEMAP.md` (new modules), `docs/plans/fide-endorsement.md` (Baku re-run note, RISK-016 fixed).
- B10 e2e: the late entrant's TRF bye codes `+` → `F` in `e2e/tests/api/arbiter-flexibility/late-entry-and-move.spec.ts` (3) and `e2e/tests/api/altbach-day/02-swiss-chaos.spec.ts` (2). Checked and unchanged: `stage-cut-tie-policies.spec.ts` (an all-draws round robin stays fully tied under D1.2 / D1.3), `config/tiebreaks.spec.ts` (no values pinned), KO double-forfeit and force-complete specs (they read the block code, not the text). Not verified (needs a database run): engine-dependent Swiss team pairings after forfeited matches in `altbach-day/06-derived-teams.spec.ts`, Baku pairings in `lifecycle/swiss-baku.spec.ts` (order checks only), and any UI spec that reads the changed help texts.

## Decided, not implemented

- Automatic Berlin count for a level team knockout match (D3.5): needs a new `KoTiebreakPolicy` value (schema change).
- ~~Category prizes with "no double prizes" (D6.3)~~: implemented (see D6.3).
- ~~Prize amounts rounded to whole euros (D6.2)~~: implemented (see D6.2).

## Still open

- A running team knockout acts on its stored `koThirdPlaceMatch` / `koTiebreakPolicy` from the next generation on (D3.5). Accepted: the forms offered both before and the generator ignored them, so the stored value is what the arbiter chose.
- The arbiter-key migration (D5.8) puts unclaimed spellings under a claimed profile with the same new key (unclaimed "Müller" joins a claimed "Mueller"). Accepted: this is the rule. Old public links to a stub merged into a claimed row, and to names that lost letters other than ä/ö/ü/ß, answer 404.
- The arbiter-key migration needs the ICU collation `und-x-icu` (in postgres:16 and 16-alpine); without it it rolls back and Prisma marks it failed (`migrate resolve`).
- `entrants-check.ts` race (D4.6 / B8): a player withdrawn while a generation runs can keep a requested-bye row; an integration test pins it.
- The DWZ preview's development coefficient for rated players against the 2026 Anhang 1.2.1 parameters (D6.4); three `it.fails` in `formulas-acceleration-boundary.test.ts` belong there.
- The DSB's joint first-DWZ iteration (Gesamtiteration) is not reproduced by the preview (D6.4).
- `pointsAdd` is both the arbiter's adjustment and the WAM joker points of the group draw; a stage carry-over of `pointsAdd` is deferred (D1.5).
- JaVaFo's handling of `F` vs `+` in the engine input (D2.4) and its NoSuchElementException on a 2-player file with only `H` rows (D2.1): unverified / not fixed.
- The Baku FPC run must be repeated (D2.3).
- A double-forfeited Armageddon game still goes to black (D4.4).
- The pairing preview shows team points on the 1 / ½ / 0 scale, the stored round view in standings match points (D3.3, pre-existing).
