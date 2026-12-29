# QA matrix — Team leagues (public pages, statistics, kiosk, reports)

Per `src/components/CLAUDE.md` UI/UX QA harness. Plans: `docs/plans/team-leagues.md` (Phase 6) and the SVW WTO port `docs/plans/league-wto-port.md` (rule text and readings: `docs/plans/league-wto-rules.md`). Tick every cell before merging changes that touch a public league page, the league statistics, the league kiosk views, the league reports or a WTO rule (squad lists, lineups, match report, withdrawal, postponement, rollover).

## Setup

1. Postgres: `docker compose up -d`; a throwaway database for a branch with migrations (`prisma migrate deploy` against it, never `migrate reset`).
2. Dev server: `npm run dev -- -p <free port>`.
3. Data: run `e2e/tests/api/team-leagues/end-to-end.spec.ts` (or `public-pages.spec.ts`) against the server — it seeds a season with two divisions, three clubs, captains, results, a postponement and the rollover. Publish the divisions (visibility PUBLISHED).
4. Open `/public/events/<season-slug>` and follow the links.

## Roles × viewports × locales

The league pages are public. Signed-in roles appear to confirm a session adds nothing but the edit pill.

| Role         | 375px | 768px | 1280px | 1920px |
| ------------ | ----- | ----- | ------ | ------ |
| Anonymous    | [ ]   | [ ]   | [ ]    | [ ]    |
| PLAYER (captain) | [ ] | [ ] | [ ]    | [ ]    |
| ARBITER (director) | [ ] | [ ] | [ ]  | [ ]    |
| ADMIN        | [ ]   | [ ]   | [ ]    | [ ]    |

Repeat in DE, EN and one RTL locale (`ar`), and spot-check `sr` (Cyrillic).

## Surfaces

### Season page `/public/events/<slug>` — league plan
- [ ] Every PUBLISHED division appears, by level, nested under its division above; a DRAFT division never.
- [ ] Each shows its leader (shared first place: all names), "n of m rounds", the next match day (or "no match day set"), ▲ promotion link to the division above, ▼ relegation links to the divisions below.
- [ ] Links: division page, season statistics, `/help/leagues`.
- [ ] Clubs list below (Phase 3).

### Division page `/public/tournaments/<slug>/division` (tab "Division")
- [ ] Table with crosstable (round robin): rank, zone marker ▲▼△▽◇◆ + legend, team links, one column per opponent (struck results in parentheses + legend), MP, BP, every tiebreak column with its abbreviation and its full name (header title + legend line).
- [ ] Deduction mark * and the footnotes (deductions, § 15 (6), withdrawn last, unconfirmed / held back).
- [ ] Withdrawn team muted and labelled.
- [ ] "after round n of m" counts only rounds with a counted match.
- [ ] A multi-stage / grouped division: the note pointing to the standings; a cup (KNOCKOUT_TEAM): the bracket link, no table.
- [ ] Progress table; match days with dates, postponed marker, venue, result links to the match cards, team links.
- [ ] Empty states: no teams, no pairings.

### Match card `/public/tournaments/<slug>/matches/<id>`
- [ ] Teams (links), score, date (full), venue (central round marked), postponed-from, host club, club remark; never the director's remark.
- [ ] Boards: board, home / away player with title and rating, colour of the home player (□ / ■ + text for screen readers), result; a forfeit in words; an official score shows "played: …".
- [ ] Release results OFF + report ENTERED / CONFIRMED / DISPUTED: "awaiting approval", no score, no results, no names.
- [ ] Release results ON: score shown, "unconfirmed" pill.
- [ ] Lineup division, release lineups OFF, no public result: names hidden with the note; ON: names once both lineups are in.
- [ ] No boards yet: "The lineups are not known yet."

### Team page `/public/tournaments/<slug>/teams/<teamId>`
- [ ] Club (link to the club page), place "Rank r of n · MP · BP" (link to the division).
- [ ] A division played in groups or in stages: no place; "played in groups / stages" with a link to the standings (also in the league plan instead of the leader).
- [ ] Lineup division: no "Board" column; only players whose lineup is public are listed (one side submitted: nobody of it, on no public page, JSON, player page, profile or kiosk).
- [ ] Squad: roster by board, then substitutes (S); appearances, games, points († official), %, forfeits +w / −l, performance; withdrawn players muted.
- [ ] Fixtures with match-card links; calendar subscribe / download links work (webcal + .ics).

### Statistics `/public/tournaments/<slug>/statistics`, `/public/events/<slug>/statistics`, club page
- [ ] Top scorers, best percentage with the minimum-games sentence (division setting vs default), best per board (division only).
- [ ] Footnote: games / forfeits / byes / performance / official / struck (when any) / season rule (season and club) / released.
- [ ] A person who played for two divisions or two teams of a club: one line, both teams listed.
- [ ] An erased (opted-out) player: absent from the lists, anonymised in squads.
- [ ] Club page: teams across divisions (team + division links), website (only http/https), venues (no internal note; only venues a public fixture of the season uses), fixtures (home-only filter), statistics (only the club's divisions' rounds for the minimum games); never contact data or the ZPS code.
- [ ] Season statistics with more than 50 players: previous / next per list, "Page p of n"; the JSON's `pages`.
- [ ] Forfeits column: "+w / −l", with a drawn forfeit "+w / =d / −l".

### Division setting
- [ ] Settings → Other → "Player statistics": minimum games (1–100, empty = default) on every team type; saved, shown in the minimum-games sentence.

### SVW WTO as the default (league WTO port, phase 1)
- [ ] Create a team round robin inside a league season: Settings → Other shows the SVW values without applying a preset — match points 2 / 1 / 0, tiebreaks board points → direct encounter (mini-table) → Berlin count of the direct encounters, § 15 (6) deduction incl. title, strike threshold 50 %, withdrawn last, results entered by the home captain, report mode "The report counts at once", violation mode "Build the boards, warn the director", squad rules 16 / first 8 regulars / two lists / reserve only higher / window "until the 3rd-last round" / late entries need approval / no guests, forfeit cap 2, lock-in 3, both postponement limits on.
- [ ] Attach an existing team tournament without league settings to the season (event form, or the settings' event select): the same values; one with a league setting of its own: unchanged. A test copy or a tournament with a round under way: unchanged.
- [ ] A team tournament outside a league season and every individual type: the old defaults (no deduction, no strike, EITHER), nothing league-specific shown.
- [ ] Every new field's help text cites its paragraph ("SVW WTO § …"); DE / EN / `ar` / `zh` show "SVW", "WTO", "§".

### Team lists and changes during the season (league WTO port, phases 2–3)
- [ ] Squad editor (Season → Squad lists): team column "Regular of I · Reserve of …" / "on no team"; the form's reserve team and reserve place; per team the counters "n / 16 places · n regulars (n needed)", red when too long / too short, "(+2 for youth players)" where set, "changes closed" once the window is closed.
- [ ] 17th entry, a second regular team, a reserve in a lower team, a second guest, a top-boards breach: director → the explained block with "Accept"; club admin → 409 with the block's text and "only the director can accept"; another club's team is named only as "n team(s) of other clubs" to a club admin.
- [ ] From round 1: a club admin's new entry / change is "Pending" and "late"; the director approves → the officials of the division's teams get one mail each (DE / EN subject in the director's language); a rejection → the club's admins.
- [ ] Once the third-last round is played: club admin refused with "changes closed …"; the director gets SQUAD_WINDOW_CLOSED; a reorder of a started team's list: SQUAD_MOVE_AFTER_START.
- [ ] Lineup dialog: options show "Regular of I", "Reserve of I", "on no team"; a player not on the team's list → LINEUP_NOT_ON_TEAM_LIST; a reserve after three nominations in the higher team → LINEUP_LOCK_IN in the lower team.
- [ ] Team-club dialog: "Second club (joint team)" select; in a division without joint teams the explained block; the team list shows "Club / Other".
- [ ] Captain page (`/league/my/teams/<id>`): participation card — state, deadline, "Confirm participation" / "Withdraw confirmation"; after the deadline or with too few regulars the refusal text.
- [ ] Round 1 readiness of a lineup division: "These teams have not confirmed their participation for the season: <teams>" (a notice; generating still works).
- [ ] Division form → Other → squad rules: "Youth places (17 / 18)" field with help; DE / EN / ar / zh labels fit at 375 px.
- [ ] Blocks, each as an explained block for the director (accept) and a 409 for a club admin: SQUAD_LIST_TOO_LONG, SQUAD_TOO_MANY_TEAMS, SQUAD_RESERVE_NOT_HIGHER, SQUAD_TOO_MANY_GUESTS, SQUAD_TOP_BOARDS_RATING (Ober-/Verbandsliga division with top boards 2 of 5), SQUAD_JOINT_TEAM_NOT_ALLOWED, SQUAD_AFTER_DEADLINE, SQUAD_WINDOW_CLOSED, SQUAD_MOVE_AFTER_START; SQUAD_TOO_FEW_REGULARS only at the participation confirmation; SQUAD_ENTRY_FIELDED on removing an entry already nominated. A list the director accepted does not block the next unrelated change.
- [ ] Two youth players under 20 on places 17 / 18 where "Youth places" = 2: accepted; a 17th adult: SQUAD_LIST_TOO_LONG; an entry without a birth date is no youth player.
- [ ] Captain confirms participation (`/league/my/teams/<id>`) → the director's team list shows "confirmed on …"; after `participationDeadline` the captain gets the refusal, the director can still confirm.

### Match day (league WTO port, phase 4)
- [ ] Division form → Other → lineups: "Saturday and Sunday are one match day" checkbox with help; the violation-mode and report-mode help texts name WARN / HOLD and DIRECT / CONFIRM / DIRECTOR (no "until the next update"); the minimum-players field shows the default (half the boards) when empty is not chosen.
- [ ] WARN (default): a captain saves a lineup out of order → toast "Lineup saved and the boards built; it breaks a rule …"; the captain page lists "Rule findings of your lineup" (board, name, rule, "at the lineup", "open"); the director gets one mail (DE / EN); once the boards are built the opponent's captain sees "Rule findings of the opponent's lineup", never before.
- [ ] HOLD: the same lineup shows "waits for the director's decision", no boards.
- [ ] A player of another club in a captain's lineup: refused "on no list of the club" (both modes).
- [ ] Director → match card → Lineups: the findings box under the lineup; → Match report: "Rule findings: <team>" per side, "accepted by the director" after an acknowledged submission.
- [ ] DIRECT: a captain's entry shows "Counts as reported since …"; the other captain sees only "Dispute" with the dispute question; the round completes when every match is reported; a dispute after that still works (status Disputed).
- [ ] DIRECTOR: the entry shows "awaits the director's approval"; the other captain sees only "Dispute"; the director's card says "awaits your approval".
- [ ] Fewer than half the boards staffed (WARN): after the report every board shows an official forfeit score for the opponent, the finding says "match scored as lost by forfeit"; clearing the official score in the match report marks it "scoring lifted by the director" and a corrected entry does not apply it again.
- [ ] Same player for two teams of the club on Saturday and Sunday: the "One team per player and match day" finding sits on one side only — nobody played yet: the higher team (I); he played his game only for II: on I's lineup; only for I: on II's; after the second report the first match's card updates without a reload of its own report. With the weekend switch off: none; a match postponed from that Saturday: the finding on the later match.
- [ ] Director → Match report of a reported match with an order finding: "Apply the sanction" under the side's findings; clicking shows the consequence ("§ 15 (3) Satz 3 … boards 2 …") with Confirm / Cancel; confirmed: the board shows an official forfeit score, the finding "boards 2 scored lost by forfeit", the match score changes, the played result stays in the board table; "Lift the sanction" clears it.
- [ ] A side with an eligibility finding (e.g. not on the team's list) and an order finding: the button offers the whole match ("§ 15 (4) … every board"); after it the score is 0 : boards.
- [ ] No results yet, or a side without a finding: no button; the other side while one is sanctioned: refused with the explained message.
- [ ] The captains see "boards … scored lost by forfeit" on their findings, never who applied it; the public pages and the public audit feed show nothing of the sanction.
- [ ] Final table with § 15 (6) on: a team that won a match by a director's sanction 4:0 (played 3:1) is pulled level only by up to 1 board point (4 − the 3 won at the board), never by more.
- [ ] Results entered by the home captain (`leagueReportEntrySide` HOME, default): the away captain has no "Enter results"; EITHER: both.
- [ ] Forfeit cap (§ 14 (3) S. 4): a player who lost two boards by forfeit for team I this season (named, not appearing) → his third nomination for I: finding LINEUP_FORFEIT_CAP; his nomination for II: none (counted per team).
- [ ] Lock-in (§ 12 (3) S. 3): a reserve of I nominated three times for I → his lineup for II (where he is a regular): LINEUP_LOCK_IN finding under WARN, block under HOLD.
- [ ] Findings for each lineup rule appear with their own text (LINEUP_BOARD_ORDER, LINEUP_TOO_HIGH, LINEUP_NOT_ON_TEAM_LIST, LINEUP_LOCK_IN, LINEUP_SAME_DAY, LINEUP_FORFEIT_CAP, LINEUP_MIN_PLAYERS, LINEUP_EMPTY_NOT_LAST, LINEUP_GUEST_QUOTA, LINEUP_NOT_APPROVED, LINEUP_NOT_VALID); LINEUP_DUPLICATE_PLAYER and a player on no list of the club are refused in both modes.
- [ ] Layout at 375 / 768 / 1280 px, DE / EN / ar / zh: the findings lists wrap, no horizontal overflow.

### Kiosk
- [ ] Setup offers "Match day" for a league division only; the view shows the round on show as match cards with the same held / unconfirmed / lineup rules; standings show zones, notes and the tiebreak legend.
- [ ] Header of a league division: the same round as the match-day view (not the last round of the schedule).
- [ ] Pairings of a lineup division before the lineups are public: "—" for the names and "Lineups not published yet."

### Reports (dashboard → Reports)
- [ ] League division: "Top scorers" and "Team season sheets" (HTML and Excel) available; other tournaments: not offered (Excel 400).
- [ ] Standings report: zones and legend, deduction marks, notes; Excel: Zone column only with zones.
- [ ] Two-column standings and crosstable reports: the same zones and legend (none for a group, a later stage or a bracket).

### Team withdrawn mid-season (league WTO port, phase 5; SVW WTO § 8 (2))
- [ ] Team list → withdraw a team of a team round robin with a strike threshold (SVW preset: 50 %): the withdraw dialog shows the § 8 (2) note; "Withdraw" opens the explained block naming finished of planned matches, the threshold and the matches — nothing is written before "accept".
- [ ] Below the threshold (struck): the team row shows "withdrawn" + "matches struck (§ 8 (2))"; standings footnote "… matches are struck"; a round whose only open match is the struck one completes; the kiosk match day skips it; public pairings / kiosk pairings / match card / fixtures show "Struck"; entering a result, a lineup, a captain report or a postponement on it answers MATCH_STRUCK (class ii, "open teams").
- [ ] At or above the threshold (forfeit rest): the unfinished matches show n:0 for the opponent, every board a forfeit (a game already played keeps its result, the official score is the forfeit), the report "approved"; the round (and, last round, the tournament) completes; badge "remaining matches lost by forfeit (§ 8 (2))", standings footnote; match card / kiosk match day "lost by forfeit on withdrawal".
- [ ] Correct the withdrawal round so the treatment flips: the block names the new treatment; accepted, the forfeits are undone (struck) or written (forfeit rest).
- [ ] Reinstate: untouched forfeits reset, the rounds reopen; a board changed since → TEAM_REINSTATE_RESULTS_CHANGED, accepted keeps that board.
- [ ] Team Swiss / team knockout with a threshold: no treatment block (the dialog's note says so); the strike as before.
- [ ] Exports: DWZ export without the written forfeits; Excel standings notes; SWT export note (a match scored without boards is absent from the file).
- [ ] Locales: DE, EN, `ar` (RTL), `zh`: "§", "SVW", "WTO" present in the block, the badge and the footnote.

### Postponement under SVW WTO § 14 (6) (league WTO port, phase 7)
- [ ] Division settings → "No postponement of the last round" / "A postponed match is played before the next round": on by default; the help names § 14 (6) and no "later step" note remains.
- [ ] Match dialog → postpone a match of the last round (earlier or later): explained block POSTPONEMENT_LAST_ROUND; accepted, it moves.
- [ ] Postpone a match to a day after the next round's match day: POSTPONEMENT_PAST_NEXT_ROUND (names the next round, its day and the new day); on the next round's day itself: no block; next round without a match day: no block.
- [ ] A request names both rules (rule notice in the request list); the approval asks for them.
- [ ] Mails (SMTP log): request → the other team's officials + directors; consent / decline → requester + directors; approval / refusal / direct postpone → both teams' officials and both clubs' contact addresses; one mail per address; a withdrawal mails nobody.
- [ ] A team tournament outside a league season: neither block, no mail.

### Next season (league WTO port, phase 6; SVW WTO § 11, § 7 (3))
- [ ] Season → "Roll over": the review lists every division of the next season with its size against the target ("n teams (target 10)"), the relegation count and the "coming down from outside" input; every team has a placement select (each division / "Does not enter").
- [ ] A team withdrawn mid-season: relegated in addition to the places (also in a division with 0 relegation places), notice "§ 11 (3)"; the division below shows one more team and is not refused for it; in the lowest division it leaves the season (notice). Standings / public table / kiosk mark the withdrawn row as relegation in addition to the places.
- [ ] A team withdrawn before round 1: notice "§ 11 (3) S. 4", its division relegates one fewer.
- [ ] Waive a promotion, then waive the Nachrücker's too: "Fewer relegations (§ 11 (4))" names the team kept up in the division above; tick "waives staying up": it goes down and the 2. Nachrücker goes up.
- [ ] Enter 3 teams coming down from outside into a group with target 10 and `relegationMax` 5: the relegation count follows; above the ceiling the notice says the group grows.
- [ ] A joint team at a promotion place in a division without "joint teams may go up": the next team goes up (§ 7 (3) substitution); with the setting on it goes up.
- [ ] A shared place across a zone border: "Shared places to decide" — pick the team ranked ahead; the refusal disappears, notice names the order.
- [ ] Place a team by hand into another division / "Does not enter": the size updates live, the notice names the placement; "Create next season" applies it.
- [ ] Created: the new season's teams show no participation confirmation; the clubs' squad lists are there as pending entries with their team / reserve numbers, guest flag and e-mail ("Carry the squad lists over" off: none); the officials get one mail each (SMTP log), a second rollover attempt mails nobody again within the hour.
- [ ] Teams page of a division (league season, no round): the "move" button per team; move a team to another group of the season: players, club, number and officials follow; in the target it is ranked last. A division with a round: no button; the API answers TEAM_MOVE_STARTED (explained, no override); a target outside the season TEAM_MOVE_OTHER_SEASON.
- [ ] Locales: DE, EN, `ar` (RTL), `zh`: "§", "SVW", "WTO" present in the notices, substitutions and the move block.

### MCP tools (league WTO port, phase 8)
- [ ] `postpone_team_match` (profile core): moves an open match with the first original date kept; a last-round match / a date past the next round answers the 409 block (POSTPONEMENT_LAST_ROUND / POSTPONEMENT_PAST_NEXT_ROUND) and goes through with `acknowledge`; `scheduledAt: null` clears the postponement; an open request refuses (POSTPONEMENT_OPEN_REQUEST); a struck match MATCH_STRUCK.
- [ ] `create_next_season` (profile full): without `preview` it only previews (nothing written; refusals and notices as in the dialog); `preview: false` creates; `placements`, `tieDecisions`, `relegatedIn`, `declinedPromotions`, `declinedReprieves`, `carrySquads` / `carryOfficials` act as in the dialog.
- [ ] `move_team` (profile full): moves a team between two divisions of one season without rounds; TEAM_MOVE_STARTED / TEAM_MOVE_OTHER_SEASON pass through, not overridable.
- [ ] `docs/mcp-endpoint.md` lists the three tools (generated table current).

### Help page `/help/leagues`
- [ ] DE and EN: the sections "SVW WTO as the default", "Team lists (§ 12)", "Changes during the season (§ 12 (2))", "Rule breaches on the match day", "A team withdraws (§ 8 (2))", "Next season (§ 11)" in the table of contents and on the page; the postponement limits (§ 14 (6)) under "Match days"; another locale shows English with the note.
- [ ] Every paragraph number named there matches `docs/plans/league-wto-rules.md`; the UI labels it quotes ("The report counts at once", "Build the boards, warn the director", "Roll over to the next season", "Carry the squad lists over") match the screens.

## Accessibility
- [ ] axe-core: zero WCAG 2 A/AA violations on every surface above (zone glyphs have sr-only text, colour cells have sr-only text, abbreviations have titles).
- [ ] Keyboard: every link reachable; focus visible.
- [ ] Print (Ctrl+P): chrome tabs, calendar links and navigation hidden; tables not cut.

## Offline binary
- [ ] A synced division (taken offline alone or with its event): division, statistics, team and match-card pages, their JSON and the league tabs render on the laptop / LAN (`Tournament.remoteLeagueSeason`).
- [ ] Season page: the league plan replaced by the "online only" notice; season statistics and club page: the notice; their JSON: 409 `OFFLINE_UNAVAILABLE` (feature `leagueSeasonPages`).
- [ ] Kiosk match day works offline.

## Non-league regression
- [ ] A team tournament outside a league season and each individual type: no "Division" / "Statistics" tab; the league URLs answer 404; standings / crosstable / pairings unchanged.
