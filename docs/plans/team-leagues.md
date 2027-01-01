# Team leagues (season, divisions, clubs, captains)

## Context

OpenPairing runs a single team round robin end to end (Berger schedule with 1–4 cycles, 2/1/0 or board-point
scoring, five team tiebreaks, SWT import/export, public standings). It has no league layer: no season, division,
promotion/relegation, per-match date or venue, per-match lineup, club that owns teams, or captain who reports results.

The goal is a regional, nuLiga-style league: a season with several divisions, home/away matches at club venues,
clubs with several teams, captains with accounts who submit lineups and results that the opponent confirms.

Findings that shape the plan:

- The `bracket` project (a sibling checkout) has no league concepts (no seasons, home/away, boards, tiebreaks). Decision: it is not
  used as an oracle. Differential testing replays real published seasons (Schachbundesliga, nuLiga SVW) instead.
- Two ideas are still taken from bracket: named scoring profiles per group (already covered by `pairingsAccordingTo`)
  and "position N of group X feeds the next stage" (already covered by the stage pipeline; reused for play-offs).
- `docs/plans/feature-gap-analysis.md` section K lists lineup deadlines, lineup validation, captain/reserve and
  division tracking as missing here (its "swiss-manager" column is this repo); this plan closes those gaps.

Decisions taken with the user: regional nuLiga-style first (Bundesliga is a subset); captain accounts with opponent
confirmation; real league data for differential tests; all four feature blocks in this plan.

## Working mode

- Worktree `team-leagues` (never the main checkout). Committed plan: `docs/plans/team-leagues.md`.
- Per phase: Opus agent implements → Fable reviews the diff → Opus agent fixes the findings → gate
  (`npm run lint`, `npx vitest run <areas>`, i18n parity, scoped e2e). Code, commits, comments in English.
- Every new key is authored in `de` + `en` and propagated to all 31 locales.

## Model (all migrations additive: new tables and nullable columns, no rewrite, no long lock; rollback = drop)

| Concept | Shape |
|---|---|
| Season | `Event.kind` (`STANDARD` \| `LEAGUE_SEASON`) + `seasonLabel`; a season is an event, its hub becomes the Ligenplan |
| Division | a tournament of the season (`RR_TEAM`; `SWISS_TEAM` / `KNOCKOUT_TEAM` allowed for lower leagues and cups) with `leagueLevel`, `promotionSlots`, `relegationSlots`, `parentDivisionId` |
| Club | new `LeagueClub` (name, short name, contacts, optional link to the rating directory `Club` by ZPS), `ClubVenue` (numbered, address) |
| Team ↔ club | `Team.leagueClubId`, `Team.clubTeamNumber` (I, II, III) |
| Officials | `ClubOfficial` (user, club, role `CLUB_ADMIN`) and `TeamOfficial` (user, team, role `CAPTAIN` \| `DEPUTY`) — scoped grants, no new global role |
| Squad list | `SquadEntry` (season, club, rank, person identity keys, regular of team N / substitute, status, approvedAt) |
| Match facts | on `TeamPairing`: `scheduledAt`, `venueId`, `hostClubId`, `postponedFrom`, `reportStatus` (`OPEN` → `ENTERED` → `CONFIRMED` \| `DISPUTED` → `APPROVED`) |
| Lineup | `MatchLineup` (teamPairing, side, ordered squad entries, submittedBy, submittedAt) |

Person identity across divisions uses the existing identity keys (`isSamePerson`, `src/lib/event/`); `Player` rows stay
per tournament and are materialised from the squad list.

## Phases

**0 — Groundwork.** Commit this plan to `docs/plans/team-leagues.md`.

**1 — Real-season differential harness (before any feature work, it tests today's code).**
- Fixtures under `src/lib/tiebreak/__tests__/fixtures/real/schachbundesliga/` and `real/nuliga/`: two or three finished
  seasons each (fixtures, board results, published final table), `expectations.json`, `README.md` with source URL and
  download date; player names pseudonymized as in the SWT fixtures. `crafted/` for forfeits, withdrawn team, level ties.
- One parametrized test per producer: replay board results → `loadClassicStandings` → compare rank order, MP, BP.
  Mismatches are written up in `docs/plans/team-leagues-diff-findings.md` (pattern: `javafo-vs-bbp-fuzz-findings.md`).
- New team tiebreak `TEAM_BERLIN` via the `add-tiebreak` skill (reuse the count in `src/lib/knockout/team-tiebreak.ts`),
  and the forfeit rule of league regulations (forfeit win counts as BP scored, minimum boards/2 + ½, for tiebreaks) as an option.
- Schedule check: OpenPairing's Berger schedule vs the published fixture list, on invariants (every pair once per
  cycle, home/away balance), since leagues hand-tune pairings.
- Outcome: `docs/plans/team-leagues-diff-findings.md` (F1–F7). The forfeit rule was not built: no published table
  needs it (F4); it moves to Phase 2 with the regulation presets (F1, F2, F5).

**2 — Season, divisions, clubs.** Migration; `src/lib/league/` (season, division order, promotion/relegation zones,
`planSeasonRollover`: promoted/relegated teams into next season's divisions); club and venue CRUD under
`src/app/api/league/…` via the `add-api-route` skill; season admin pages under `(dashboard)/events/[id]/`.
Zones appear as markers in standings; play-off groups reuse the stage pipeline (`src/lib/stages/`).

**Phase 2 review fixes (2026-12-19).** The rollover's capacity counts every place a division frees (its relegated
teams and its own teams going up); a promotion place blocked by the club rule or waived (`declinedPromotions`) passes to
the next eligible team of the table, shown as an explained substitution (swap of two club teams: a notice); a
multi-stage division is read from its pipeline's final ranking (else `NO_FINAL_TABLE`). The struck matches of SVW
§ 8 (2) are one set (`loadStruckTeamIds`, as of the table's round, the planned match count as denominator) read by the
standings, progress table, crosstables and Excel exports (struck results in parentheses, legend; the SWT export notes
it). The tournament POST checks the division above; the settings PUT checks it inside its transaction; a linked season
stays a season; copies drop the club number; club contact data only for the club's creator and admins (fielding a team of it
grants nothing — Phase 2b review; Phase 5 adds `ClubOfficial`); the club directory is hosted only (offline: 404).

**3 — Match dates, venues, postponement.** Per-match `scheduledAt` / venue / host on `TeamPairing`, defaulting from
`RoundSchedule`; postponement request → opponent consent → director approval (explained blocks from `src/lib/blocks/`).
Verify and adapt `src/lib/results/round-status.ts` so a postponed match does not block entering later rounds.
Per-team and per-club fixture lists; extend the existing iCal route per team and club.

**Phase 3 result (2026-12-19).** Migration `20261220090000_team_leagues_match_facts` (additive: nullable / defaulted
columns on `Tournament`, `Team`, `RoundSchedule`, `TeamPairing`, the `PostponementRequest` table; no rewrite).
- Facts per match (`TeamPairing.scheduledAt`, venue + snapshot, host club, `postponedFrom`, two remarks), a round's
  day and central venue on `RoundSchedule`; one resolution `effectiveMatchFacts` (own → central → home club → round
  date) behind the dashboard card, public pairings / fixtures, kiosk, reports, Excel, iCal and push.
- Postponement: request → opponent consent → director approval / refusal (pure `postponementTransition`, actor
  `director` today, `teamOfficial` ready for Phase 5); division rules "only earlier" and "N days ahead" are class-i
  blocks at approval / direct postpone; the director can move a match directly.
- Draw numbers (`Team.drawNumber`, set or by lot, before the schedule) feed the one seeding of `rr-team.ts`;
  schedule options swap home / last two rounds / central last round / mirrored return leg (findings: Phase 3 status).
- Round status (part C): result entry already accepted any round not COMPLETED (`enterTeamResultsTx`), so nothing
  was loosened there. Changed: an RR_TEAM division of a league season counts the decided matches of rounds not
  completed (team standings, team crosstable, the completed-round bound of public / kiosk tables; `played-matches.ts`);
  a round with a postponed open match stays IN_PROGRESS and the pairing view says so. SWISS_TEAM / KNOCKOUT_TEAM keep
  PREVIOUS_ROUND_INCOMPLETE, now with the note "a postponed match must be played or decided first". Every other
  tournament (individual types, RR_TEAM outside a league season) reads COMPLETED rounds as before.
- Fixtures per division / team / club (home-only), per-team and per-club iCal (UID per match, SEQUENCE from the
  change stamps, LOCATION = venue); season calendar editor; conflict notices (venue clash, team twice a day).
- Offline: facts travel with a push (venue as snapshot, venue / host links server-kept); postponement requests are
  online only (`postponementRequests` feature off, OFFLINE_UNAVAILABLE); the season calendar PUT is checkout-locked.
- Gate: tsc, lint, full vitest, e2e `team-leagues/match-facts-flow.spec.ts` on `next dev` with a throwaway database,
  `RUN_PORTAL64_DIFF=1`. Not run: the offline e2e profile (no bbpPairings binary in the worktree).

**Phase 3 review fixes (2026-12-19).** The review of Phase 3 (8 major, 15 minor findings) is fixed:
- One predicate decides when a team match counts (`isMatchDecided`, `src/lib/league/match-decided.ts`): a COMPLETED
  round decides every match; in a round not completed a match counts only with a board between two players and no
  board NOT_PLAYED — the forfeit / boardless rows of a schedule written before the squads prove nothing. Table rule,
  final table, strike percentage, withdrawal cutoffs, postponement and fixtures read it; Phase 5's match report status
  plugs into `reportDecidesMatch`.
- Every table surface of a league round-robin division reads its rounds through one loader (dashboard standings with
  round selector and board performance, progress, both crosstables, public, kiosk, Excel, prize list, rollover); the
  rule is keyed on the stage's system; non-league tournaments keep reading COMPLETED rounds (no extra query). An open
  match is no requested bye in the tiebreaks. Pinned by `table-surfaces-agree.pglite.test.ts` (real Prisma on PGlite).
- Team pairing editor: a match keeping its two teams (home / away swap included) keeps id, facts and postponement
  requests; other teams drop the facts (said in the editor), refused while a request is open
  (TEAM_EDIT_OPEN_POSTPONEMENT).
- Venues: the live `ClubVenue` row wins over the snapshot; a venue edit refreshes snapshots and change stamps. Scope:
  a match's venue belongs to a club of the division or the match's host club; a host club and a central venue belong
  to a club of the season.
- The director's note is internal (dashboard and authenticated API only); the club remark is published and says so;
  `matchFactsJson` carries no remark unless a surface opts in.
- League dates are entered and shown in Europe/Berlin whatever the browser's zone (zone named at the input); the API
  requires an ISO instant with offset.
- Non-league team tournaments: no facts line, no fixtures request (pinned by a view test).
- Match-day and season calendar writers: patch semantics (`replace: true` keeps the old whole-calendar behaviour; the
  calendar dialog sends it), the Tournament row as the serialization point of `RoundSchedule` writers, one push per
  follower device. Decision: postponement rules measure from the first original date; a "postponement" of a match
  without a date is a plain date.
- Migration `20261220160000_team_leagues_postponement_open_unique` (additive). Survives: every row. Changes: enum
  `PostponementStatus` gains CLOSED; older duplicate open requests of one match (none possible through the API, which
  checked under the round lock; only a race could make one) are set WITHDRAWN, the newest stays; a partial unique
  index on `teamPairingId` WHERE status IN (REQUESTED, CONSENTED, DECLINED). Lock: `CREATE UNIQUE INDEX` takes a SHARE
  lock on `PostponementRequest` for its build (a table created in Phase 3, small); `ALTER TYPE … ADD VALUE` is
  catalog-only. Rollback: `DROP INDEX "PostponementRequest_open_per_match_key"`, CLOSED requests set back to
  WITHDRAWN, the enum value stays (PostgreSQL cannot drop one); the dedupe is not undone (migration header).
- Also: a request of a match decided meanwhile closes (CLOSED) with the result entry; a withdrawal records who; a date
  change while a request is open is refused; a grouped team stage refuses draw numbers / schedule options
  (SCHEDULE_OPTIONS_GROUPED_STAGE); the draw-number and schedule writers take the Tournament row lock; the public club
  fixtures need a published division with a team of the club; iCal feeds vary by cookie and language and link by web
  address; SEQUENCE counts seconds; the offline push keeps a venue link only while the snapshot names that venue; a
  restore drops postponement requests (server-kept history), a push keeps the server's. `scheduleLastRounds` /
  `scheduleReturnLeg` stay TEXT columns: every write goes through a Zod enum (tournament schema, backup schema), a read
  of an unknown value falls back to the default (`scheduleOptionsOf`).

**4 — Squad lists and per-match lineups.** Squad list editor with deadline and approval; `MatchLineup` replaces
"first N active members" (`seatableMembers`, `src/lib/pairing/round-generation/team-entrants.ts`) when a division is in
league mode; boards are built from the two lineups through `buildMatchBoards`. Pure validators in `src/lib/league/lineup-rules.ts`:
board order against squad rank (extends `src/lib/team/check-order.ts`), minimum players, eligibility, lock-in after N
appearances in a higher team (Festspielen, N configurable per season — per division since the league WTO port, `leagueLineupRules.lockInAppearances`; the Event columns `squadGuestQuota` / `squadLockInAppearances` / `squadMaxRosters` were moved into the divisions and dropped by migration `20261221000000_league_wto_defaults`, docs/plans/league-wto-port.md). Violations are explained blocks the director can accept.

**Phase 4 result (2026-12-19).** Migration `20261220170000_team_leagues_squad_lineups` (additive; header in the file).
Survives: every row and value. Changes: five nullable `Event` columns (`squadDeadline`, `participationDeadline`,
`squadGuestQuota`, `squadLockInAppearances`, `squadMaxRosters`), `Tournament.leagueLineups` (NOT NULL DEFAULT false —
catalog-only, every tournament keeps seating its members) and `leagueLineupRules` (nullable TEXT holding JSON),
`Team.participationConfirmedAt` / `squadSnapshot`, `Player.squadEntryId` (no FK, no index), enums `SquadEntryStatus` /
`LineupSide`, tables `SquadEntry` and `MatchLineup` (empty). Lock: ACCESS EXCLUSIVE on Event / Tournament / Team /
Player for catalog-only `ADD COLUMN`s (milliseconds, no rewrite); the new tables' foreign keys validate empty tables.
Rollback: drop the two tables, the two enums and the added columns, then `migrate resolve --rolled-back`; only squad
lists, lineups and confirmations written since are lost (built boards and materialised players stay).
- **Model.** `SquadEntry` per season and `LeagueClub`: rank (one list per club across its teams), the person (the
  identity keys `isSamePerson` compares, ratings, title), `teamNumber` (regular of club team N, null = substitute),
  `isGuest`, `validFrom` / `validUntil`, status PENDING / APPROVED / REJECTED with `approvedAt` / `approvedById`,
  `lateEntry`. `MatchLineup` per match and side: `entries` (JSON: board, player, squad entry, name, rank, team number,
  guest — the squad facts as they were at submission), `acceptedRules`, `submittedById` (no FK: the Phase 5 captain
  seam), `submittedAt`. League mode is a division switch (`Tournament.leagueLineups`, `isLineupDivision`: a team type of
  `isLeagueDivisionType` only); it is locked after round 1 (400 `leagueLineupsLockedAfterRound1`).
- **Rules** (`lineup-rules.ts`, pure, on `check-order.ts`): boardOrder, tooHigh, emptyNotLast, emptyNotForfeit,
  duplicate, minPlayers, notInSquad, notApproved, notValid, higherRegular, guestQuota, forfeitCap, lockIn, sameDay —
  each switchable per division (`leagueLineupRules`; `duplicate` never, review m1), on by default; a rule with a value applies only once its value is
  set (minimum players and forfeit cap per division, guest quota and lock-in per season). Each is an explained block
  (`LINEUP_*`); `duplicate` is class ii (no board holds one player twice), the rest class i, the accepted rules stored
  on the lineup. Cross-team rules (forfeitCap, lockIn, sameDay) read the season's other league divisions when the squad
  is live, the division alone otherwise (offline).
- **Generation.** In league mode a schedule is written without boards (`pendingLineupBoards`; a bye scores its full
  board points without rows; every active team is eligible; no short-team notices); the team pairing editor writes no
  boards either. A match's boards are built when its second lineup arrives (`buildMatchBoards` with `fixedBoards`: a
  lineup board stays its board, an empty seat is lost by forfeit); a lineup change rebuilds them until a board has a
  result or an online game (LINEUP_AFTER_RESULT). A squad entry is materialised as a Player + TeamMember of the
  division at the lineup submit (`Player.squadEntryId`, starting rank under the Tournament row). A non-league team
  tournament runs exactly as before (pinned by the characterization snapshots and `squad-lineup-flow.pglite.test.ts`).
- **API.** `GET/POST /api/league/seasons/[id]/squads`, `PATCH/DELETE …/squads/[entryId]`, `PUT …/squads/order`,
  `GET/PUT …/squad-settings`, `PUT /api/tournaments/[id]/teams/[teamId]/participation`,
  `GET /api/tournaments/[id]/team-matches/[matchId]/lineups`, `PUT/DELETE …/lineups/[side]`. Squads: the season's
  owner or the admin tier (`requireEventAccess`); lineups: `requireTournamentAccess` / read access. Blocks:
  SQUAD_AFTER_DEADLINE (accepted → `lateEntry`), SQUAD_MAX_ROSTERS, PARTICIPATION_AFTER_DEADLINE (class i),
  SQUAD_ENTRY_FIELDED (class ii: end the validity instead).
- **UI.** Squad lists page `/league/seasons/[id]/squads` (linked from the Ligenplan): season rules, club picker, the
  club's teams with participation, the list in rank order (move up / down, regular / substitute, guest, validity,
  approval, late mark, appearances and forfeits this season), entry dialog. Lineup dialog from the team match card
  ("Lineups"; the card says when boards wait for the lineups): one select per board (squad list or team players), the
  single-team violations live before saving, the server's cross-team violations, accepted blocks, withdraw. Division
  settings: league mode, rule switches, minimum players, forfeit cap.
- **Offline.** `MatchLineup` travels with backup and sync (entries by player starting rank); a division's squad travels
  as `Team.squadSnapshot` (refreshed at checkout, tournament and event); squad administration routes are
  OFFLINE_UNAVAILABLE (feature `squadLists`), the settings PUT checkout-locked. Offline the dialog says the cross-team
  rules are checked after sync; on push the server re-checks them (`recheckDivisionLineups`) and answers
  `lineupNotices`, shown as a toast — never a refusal.
- **Decisions where the plan was silent.** Boards are built from lineups at submit, not at generation. An empty
  lineup = the team did not come (every board forfeited). The regulation presets do not set lineup rules (Portal64's
  values are per-league data; the regulations differ): the director sets them per division. Forfeit cap counts like
  Portal64 (earlier forfeits plus this board above the cap). Lock-in sums the appearances in all higher teams. A
  completed round refuses a lineup change (400); a lineup's audit is TEAM_UPDATED with its meta, accepted blocks
  audited as elsewhere; squad edits are not audited (the approval is stamped). A deleted squad entry leaves a
  dangling `Player.squadEntryId` (no FK). Knockout tiebreak sub-rounds still seat members. Squad settings are
  server-only Event columns (not synced). Portal64 comparison: P16, P17 in `team-leagues-diff-findings.md`.

**Phase 4 review fixes (2026-12-19).** The review of Phase 4 (3 major, 11 minor findings) is fixed; no migration.
- **M1 — a match without its two lineups is open.** `matchAwaitsLineups` (beside `isMatchDecided` in
  `match-decided.ts`; `awaiting-lineups.ts` loads them) is counted into the team round-status rules
  (`teamRoundStatusAfterEntry` / `disputeTeamRoundStatus`, `TeamRoundOpenMatches`) by every writer: result entry,
  online settle, fill-random, the team pairing editor, the dispute. A league round therefore completes only when every
  match has boards and results, so the next Swiss round, the final table and the completion follow the same rule (a
  team round robin writes its schedule at once, as before). Force-complete refuses with FORCE_COMPLETE_MISSING_LINEUPS
  (class i; reason names the matches "Home – Away"). **Decision:** accepted, such a match stays without boards at 0–0
  and counts as a match neither team turned up for — both teams lose it by forfeit (the forfeit-loss match points,
  `teamMatchUnplayed`); the consequence text says so, the audit records the matches (BLOCK_OVERRIDDEN with their
  ids). To enter the lineups later the director reopens the round.
- **M2 — personal data.** `Team.squadSnapshot` is in the global omit of both clients (`DB_GLOBAL_OMIT`, `db.ts`): no
  whole-row Team read (team lists, the teams page's client props, the tournament GET) returns it; `lineup-load.ts`
  selects it, the backup and the test copy opt in. The lineup GET / PUT answer carries per squad entry only what the
  dialog shows (`lineupSquadEntryJson`: name, rank, team number, guest, status, validity, ratings, title) for every
  viewer, and the team's players outside the list without identity keys. **Decision on the snapshot / backup:** a
  snapshot entry carries the rules' facts and the identity keys the binary's materialisation matches by (FIDE id,
  national id, member key, DWZ index), never e-mail, birth date, sex, federation (`snapshotEntryOf`); a backup trims a
  stored older snapshot the same way (`backupSquadSnapshot`). A division arbiter who checks a division out or downloads
  its backup therefore gets no club address book. The players the binary materialised get those facts from the live
  entry after the push (`fillMaterialisedPlayers`, empty columns only).
- **M3 — the team pairing editor.** A match that keeps its two teams keeps its lineups under their ids, the sides
  following the teams on a swap, and its boards are rebuilt from them; a match given other teams loses them (the editor
  note `teamEditor.leagueLineupsNote`); a match with a board result is refused as before (PAIRING_HAS_RESULT).
- **m1** `duplicate` is not switchable (`SWITCHABLE_LINEUP_RULES`; a stored `false` is ignored and dropped by the
  schema); the submission schema refuses the same entry or player twice; the same person by entry and by player is the
  class ii block. **m2** decision: the classic board-player edit is refused in league mode (400 `boardEditUseLineups`,
  the selects are hidden on the card) — the lineup dialog is the one way. **m3** a knockout tiebreak sub-round takes
  no lineups (400 `lineupTiebreakRound`, no button); generation and the editor seat it from each team's lineup in the
  tied match (`loadFieldedLineups`, the lineup boards; an Armageddon its board 1). **m4** materialisation reads every
  division player under `lockTournamentPlayers` and the Tournament row, takes the entry's own row, else the one same
  person (`isSamePerson`, then linked), else creates one; a team player picked as an entry is linked too. **Decision:**
  a person plays for one team of a division (the plan's "regular of one team" rule; Portal64 keeps one Kader per team)
  — LINEUP_PLAYER_OTHER_TEAM (class ii, workaround: change the lineup). A withdrawn team (400 `lineupTeamWithdrawn`)
  or player (400 `lineupPlayerWithdrawn`) fields nobody. **m5** deleting a player a lineup names is refused
  (DELETE_PLAYER_IN_LINEUP, class ii: change the lineup or withdraw; single and mass delete — the single delete reads
  the league flags with its player read, the mass delete reads the lineups only in a team type, the type coming from
  the Tournament row lock it already takes), and the second lineup
  refuses to build boards on the other side's stale player (400 `lineupStalePlayer`). **m6** in league mode no
  participant-sort, board-order or round-1 unrated check runs (`SortCheckSettings.leagueLineups`; the Swiss team
  unrated preflight was confirmed — every team is unrated without a roster — and is skipped); the team order is the
  starting rank / draw numbers. **m7** a test copy copies the lineups (players remapped, `MATCH_LINEUP_FIELDS`) and
  writes the original's live squads as its teams' snapshots. **m8** the re-check runs after the commit
  (`afterPushCommitted`, an error only logs), on the matches whose lineups the push brought new or changed plus those
  naming a squad entry changed online since the previous push or the checkout (each notice once), with every rule
  against the live squads and one cross-team read for all of them (`loadCrossTeamRows` / `crossTeamFactsOf`); a push
  without lineups reads no lineup; an event push carries the notices per tournament. Not seen: a squad entry deleted
  online. **m9** the regulation text is not in the repository: kept as Portal64 (cap exceeded, counted with this
  board) and recorded as an open question in `team-leagues-diff-findings.md`. **m10** `entryFielded` reads by the
  season's divisions; the PATCH names clubs; `lockClubSquad` locks the club row first; one person once per club list
  (400 `squadPersonOnList`); the squad-entry DELETE is a destructive token route; a restored `leagueLineupRules` is
  normalised (invalid → null); league mode's round-1 lock is re-checked under the transaction; the lineup PUT reads its
  answer after the commit. A league bye has no board rows: only Berlin reads boards and skips byes; the individual
  board statistics count no bye game for a league bye (no player sat). **P19** (guest quota) fixed: distinct guest
  players.
- **Characterization snapshots updated** (select shape only, no new statement, no behaviour change outside league
  mode): the rounds PATCH's tournament read and the dispute's round read select `leagueLineups` / the tournament's
  type and flag; the player DELETE's player read selects the tournament's type and flag; the sort-check settings carry
  `leagueLineups: false`. A non-league team tournament's mass player delete makes one extra read (the lineups; no
  rows); an individual one none.
- **Tests.** `lineup-review-fixes.pglite.test.ts` (four teams, two matches a round, only some with lineups: M1 through
  force-complete and standings, M3, m2–m8, M2 read-only and backup), `lineup-review-pure.test.ts`, round-status rules,
  DOM tests of the lineup dialog and the squad editor, e2e `squad-lineup-flow.spec.ts` extended; Portal64 lineup
  goldens 28 → 51 cases with real team numbers, compared by place and count (P18 recorded, P19 fixed).

**5 — Captain and club accounts, result workflow.** Guards `requireTeamOfficialAccess` / `requireClubOfficialAccess`
in `src/lib/auth-helpers.ts` (mutation guards beside `requireTournamentAccess`, scoped to own team / club); invite by
e-mail (reuse `invite-token.ts`, and the captain e-mail of `TeamRegistration`). Captain pages: submit lineup, enter
board results, confirm or dispute the opponent's entry (reuse `ResultDispute`, which already targets `BoardPairing`);
director approves; results are written through `src/lib/results/entry.ts` (`enterTeamResultsTx`). Audit trail per match.
Push to followers of a team on entry and approval (`src/lib/push/`).

**Phase 5 result (2026-12-19).** Migration `20261220180000_team_leagues_captains` (header in the file).
- **Migration impact.** Additive. Survives: every row, column and value. Changes: `Tournament` gets
  `leagueReportEntrySide` (default EITHER), `leagueEntryWindowHours` (null = no window), `leagueReleaseLineups` (default
  false), `leagueReleaseResults` (default true); `TeamPairing` gets `reportStatus` (default OPEN), `reportLate` and the
  nullable who / when columns; `BoardPairing.officialResult` (null); `MatchLineup.openBlocks` (default `{}`);
  `ResultDispute.raisedByUserId` / `raisedBySide` (null) and `raisedByPlayerId` DROP NOT NULL; new enums and the empty
  tables `ClubOfficial`, `TeamOfficial`, `LeagueInvite`. Constant defaults are catalog-only (PostgreSQL ≥ 11): ACCESS
  EXCLUSIVE for milliseconds per table, no rewrite, no scan; the new foreign keys validate empty tables. With the
  defaults every division behaves as before (no officials → no captain can act; results public as entered). Rollback:
  drop the three tables, the enums and the added columns; `raisedByPlayerId` SET NOT NULL only after deleting captain
  disputes (rows with a null player) — spelled out in the header.
- **Guards** (`auth-helpers.ts`): `requireTeamOfficialAccess` / `requireClubOfficialAccess`, scoped grants, no global role
  (role matrix in `docs/plans/role-separation.md`). They read no tournament permission (READ_ONLY can never satisfy them)
  and grant nothing beyond the team's / club's routes. Tests: `officials-guards.pglite.test.ts` with the real guards.
- **Invitations**: reuse `invite-token.ts` (sha256 at rest, single use, 14 days, revocable); 3 per address and hour, the
  acceptance 10 per IP and 15 minutes. **Decisions:** ~~accepting while signed in links *that* account even under another
  address~~ (superseded by the review fixes, M7: an invitation is bound to the invited address); without a session an existing
  account of the invited address must sign in first, else name + password create a PLAYER account and sign it in. The
  default address is the team's `TeamRegistration` captain e-mail. Club admins may invite club admins and the club's
  teams' officials; the division's director the team officials.
- **The workflow** (`match-report.ts`, pure, exhaustive oracle test over every state × actor × action × fact): as the
  brief, plus these **decisions**: the workflow exists only in league-mode divisions (`isLineupDivision`) — outside, the
  captain routes answer 409 `reportNotLeagueMode` and the director enters as before (no status written); a DEPUTY acts
  as a CAPTAIN, a MAIL_RECIPIENT only reads; an entry needs every board; a captain may correct the own entry while
  ENTERED (step `corrected`); a completed round refuses a captain step (the director reopens); a director's entry in
  league mode sets APPROVED once the match has every board; resolving a captain's dispute approves the match when no
  other dispute of it is open; the official score never changes the status.
- **`reportDecidesMatch`** is wired into `isMatchDecided`: CONFIRMED or APPROVED decides a match even without a board
  between two players. The entered boards count from ENTERED on, as a director's entry always did — **decision:** a
  captain entry is not held back from the dashboard table, because the release flag governs the public and the
  director sees and approves the same numbers. **While disputed** the table shows the entered results unchanged; only
  the director's resolution or a corrected approval changes it (pinned in `captain-flow.pglite.test.ts`).
- **Official score**: `boardScoringResult` (`pairing/team-score.ts`) for team scores, standings and team tiebreaks; the
  DWZ export, rated games, per-player statistics keep `result` (pinned: table flips, DWZ games do not). Refused on a
  NOT_PLAYED board. Shown as "official" beside the played result on the match card.
- **Release flags. Decision / limitation:** `leagueReleaseResults = false` hides an unapproved captain result from the
  public fixture list (JSON and page: "awaiting approval"); ~~the public standings, crosstable, pairings and kiosk are
  not filtered~~ (superseded by the review fixes, M1: every public surface follows the flag). `leagueReleaseLineups`
  shows a captain the opponent's names as soon as submitted; off, once the boards are built. Names only, never e-mail,
  birth date or identity keys (the DOM, flow and e2e tests assert it).
- **Entry window. Decision:** measured from the date the match shows (its own date, else its round's day — as
  `effectiveMatchFacts`; the writer's `matchStartAt` and the captain page's `windowEndsAt` agree); no date = no window. Late = flagged (`reportLate`, a badge, the trail), never refused.
- **Captain lineups**: Phase 4 rules. A violation cannot be accepted by a captain: the lineup is saved with
  `openBlocks` and no boards are built; the director's lineup dialog shows the open blocks and accepts them.
- **Trail, push, mail**: audit rows (`meta.report`) shown on the captain's page and the director's report dialog; push
  `push.result.entered` (only when the entry is released) and `push.result.approved`, one message per follower device;
  the "awaits your confirmation" mail to the other team's captains, deputies and mail recipients, one per normalized
  address (`groupByNormalizedEmail`), through the existing mail transport (console in development / e2e).
- **Offline.** Captain / club routes online only (feature `captainAccounts`; absent from the LAN table; the captain match
  routes blocked while checked out; since the review fixes (m2) the officials routes and the invitation acceptance too).
  A push writes every match whose board results changed as APPROVED by the pushing director (`applyPushedReports`;
  league-mode divisions only since the review fixes, M6). **Backup decision:** `TeamOfficial`, `ClubOfficial`,
  `LeagueInvite` are server-kept (accounts and addresses are personal data, Phase 4 rule); a backup carries the report
  columns and `officialResult`; a same-tournament restore re-links the officials by team name (`relinkTeamOfficials`).
- **API tokens / MCP.** Captain steps are ordinary mutations (a write-scoped token of the captain works); granting /
  revoking officials is destructive; accepting an invitation is cookie-only. The catalogue lists the captain and club
  routes in the `player` tier and the director's report route in `teams`.
- **UI.** "My teams" (`/league/my`, user menu, hosted only), team page, match page (`CaptainMatch`), club page (data,
  venues, squad list, officials), invitation page (`/league/invite/[token]`), the director's `MatchReportDialog` from the
  team match card, the officials dialog on the teams page (league mode). i18n in `de` + `en`, propagated to all 31
  locales.
- **Characterization snapshots** updated: the new columns only (officialResult, the report columns, the four division
  settings) in the select shapes; a script compared every changed line with the columns stripped (77 / 77 equal). No
  new statement outside league mode except: the dispute route reads the match only for a captain's dispute.
- **Tests.** `match-report.test.ts` (exhaustive), `captain-flow.pglite.test.ts` (lineup privacy, late entry and mails,
  own confirm refused, confirm → approve → table, dispute path, official score vs DWZ), `officials-guards.pglite.test.ts`,
  `push-reports.test.ts`, DOM tests of the captain match page and the invitation, e2e
  `e2e/tests/api/team-leagues/captain-flow.spec.ts` (director + two captains: a new account by invitation and an
  existing one).

**Phase 5 review fixes (2026-12-19).** Review findings in the scratch list of the review (7 major, 27 minor); each
major one reproduced by a failing test first. Migration `20261220190000_team_leagues_report_fixes`: one index
(`LeagueInvite (invitedById, createdAt)`, the per-inviter limit) and the CHECK "exactly one raiser" on `ResultDispute`
(`NOT VALID`, then `VALIDATE`: no rewrite, the scan under SHARE UPDATE EXCLUSIVE; every row survives; rollback in the
header). No data is rewritten.
- **M1 — one captain's entry is not a result yet.** A match in ENTERED or DISPUTED is *open* for the round-status rules
  (`matchAwaitsReport` / `MATCH_AWAITING_REPORT_WHERE` in `match-decided.ts`, counted by `countOpenLeagueMatches` into
  `TeamRoundOpenMatches.awaitingReport`, as `awaitingLineups`): it never completes a round, never syncs the tournament
  status, never lets the next Swiss round be paired, never announces the next round. The answer (CONFIRMED), the
  director's approval and a decided dispute complete the round (`completeRoundAfterReport`). A captain still corrects
  the own entry while ENTERED. Force-complete stays the director's explicit act (statuses unchanged). **Public
  surfaces:** with `leagueReleaseResults` off an unapproved captain result is held back (not shown, not counted) on the
  standings page and JSON, crosstable, progress, pairings page and JSON, bracket, every kiosk snapshot (the public
  `tournament.json` and the landing page go through them) and fixtures; with it on it is shown, counted and marked
  "unconfirmed" (per match; tables: a footnote with the count). One rule, `reportVisibility(status, view)`; tables
  through `TableRule.holdBackUnreleased`, read lazily (`loadPublicTeamStandings`, `loadCompletedRounds({ publicView })`,
  `loadPublicResultView`): no extra query for a tournament without an awaiting report. The dashboard and the
  director's exports see entered results, marked. Push was already gated (`reportReleased`) and says "not yet
  confirmed". **Not filtered (limitation):** per-player surfaces (profile statistics, player pages, the DWZ preview)
  and the engine's bracket stage ranking.
- **M2 — no captain entry over the director's results.** A captain's entry on an OPEN match whose boards already have
  results is refused (`REPORT_RESULTS_BY_DIRECTOR`, `boardsHaveResults`); a director-approved match was already
  `REPORT_LOCKED`. **Backfill decision: none.** The report columns exist only on this branch, so every match before
  Phase 5 is OPEN; a complete OPEN match counts as decided by its boards (the predicate never read OPEN as "not
  decided") and the new refusal keeps captains off it.
- **M3 — squads.** A club admin's change to an approved or rejected entry's identity, team number, guest flag, validity
  or rank (also the order PUT) sends it back to PENDING; after the deadline it is `SQUAD_AFTER_DEADLINE`, director-only.
- **M4 — lineups.** Once both lineups are in, no captain changes one (409 `lineupLockedForCaptain`; the director does);
  the second side's first lineup is always accepted (submitted without seeing the first). The release flag shows the
  opponent's lineup only once the own is in.
- **M5.** The director's report GET uses the mutation guard; the sweep also strips user ids from the postponements and
  lineups GETs for a READ_ONLY arbiter.
- **M6 — stale report status.** Every writer that rebuilds or clears a match's boards resets the report (lineup write /
  delete; a cleared board through the result entry; the team pairing editor recreates the rows, OPEN by default;
  reopen does not touch boards); a restore settles the restored reports (no boards / an unplayed board / a bye → OPEN,
  DISPUTED → ENTERED: backups hold no disputes); an offline push writes APPROVED only in league mode. The loaders that
  ask "is this match decided" select the report status (`crosstable-rounds.ts`, `progress-data.ts`,
  `withdrawal-cutoffs.ts`); `table-surfaces-agree.pglite.test.ts` runs every status.
- **M7 — invitations bound to the address.** A signed-in account of another normalized address gets 403
  `inviteOtherAccount` naming the invited address masked (on the server) and the account in use; a new account must
  type the invited address; the inviter re-issues to another address. Every acceptance writes an audit row and one
  mail to the inviter; the account is created in the stamping transaction (two acceptances at once: one wins).
- **m1 — knockout.** `KNOCKOUT_TEAM`: the regular knockout match runs the workflow (it does not advance before the
  answer); a tiebreak sub-round has no captain report (`REPORT_TIEBREAK_ROUND`, the director enters it).
- **m2 — checkout.** While a division is checked out nobody changes its officials online (director, club admin, the
  acceptance: 409 TOURNAMENT_CHECKED_OUT; reads continue).
- **m3–m6, m8–m11, m22, m27 — officials.** Removing a club admin revokes the invitations they issued; club officials
  routes write admin audit rows; limits 3/h per inviter and address, 10/h per address, 20/h per inviter. A team's
  officials belong to its director and its club's admins (linking a team to a club is the director's delegation); a
  club's creator only appoints the first admin (`role-separation.md`). Grants end with a withdrawn team, a completed
  division or a rolled-over season (read stays, writes 403 `officialGrantEnded`); captain postponements need league
  mode and carry names, no user ids; a rollover carries the officials to the same club's team (dialog option, default
  on), a copy never does; the MCP catalogue explains the scoped-grant tier.
- **m12–m16 — disputes and push.** A dispute decided on the disputes page moves the match's report: a changed board
  with disputes still open → DISPUTED, the last one decided (or a changed board) → APPROVED, the round completed when
  that was the last thing open. Resolutions the workflow writes are codes (`report:<code>`, shown through
  `disputes.reportResolution.<code>`). A push approval settles the open captain disputes and writes the trail; an
  offline approval without a board change is carried (`writePushedApprovals`). A captain's entry over the own ENTERED
  takes no automatic backup (the director's override does, scoped to the match).
- **m17–m20 — official score.** Cleared with the result played; the level knockout Berlin count uses the effective
  score; marked "official" on the public pairings, kiosk pairings and bracket, the Excel results and the match card.
  **SWT decision:** the SwissChess team file writes the official score (SwissChess computes its table from the boards,
  so writing the played result would give a table other than ours), with an export note per board naming the played
  result; the DWZ export keeps the played result.
- **m21 — restore.** Officials and open invitations follow the restored team by its backed-up id (`teams[].sourceId`),
  then its unique name; unmatched or ambiguous ones are reported in the restore answer and screen, their invitations
  revoked.
- **m23 — privacy.** Confirmed: export and erasure ignored captain disputes. The export includes them; the erasure
  blanks their text and keeps the row (the report depends on it).
- **m24, m25.** The disputes list names an official's dispute (name, side, team); the state-machine oracle is a literal
  table plus invariants over every combination and a reachability check, not a restatement of the branches.
- **sr.** The review assumed Latin; `sr.json` is Cyrillic throughout (e.g. `common` 75 Cyrillic / 0 Latin values), so
  the Latin values of Phases 3–5 were transliterated to Cyrillic (332 values; values identical to English left).
- **Tests.** `report-review-fixes.pglite.test.ts` (M1, M2, M4, M6, m1, m12, m13, m17, route refusals, SWISS_TEAM and
  KNOCKOUT_TEAM), `league-invites.pglite.test.ts`, `officials-authz-matrix.pglite.test.ts` (negative authorization per
  route: other team, other club, MAIL_RECIPIENT, revoked, READ_ONLY arbiter, read token), `club-admin-routes.pglite.test.ts`,
  `restore-officials.pglite.test.ts`, `restore-league-rules.test.ts`, `captain-disputes-privacy.pglite.test.ts`,
  `report-display.test.ts`, the extended `table-surfaces-agree.pglite.test.ts`, `match-report.test.ts` and
  `push-reports.test.ts`; e2e `captain-flow.spec.ts` extended for M1, M2, M4, M7.

**6 — Public league pages and statistics.** Ligenplan on the season hub; division page with combined table +
crosstable and visible tiebreak columns; match card (boards, ratings, colours); team page (squad with appearances and
score, fixtures); club page (all teams, venues, club-wide fixtures); player season statistics and top-scorer lists
(reuse `src/lib/tiebreak/board-performance.ts`); kiosk snapshots following `src/lib/kiosk/CLAUDE.md`.

**Phase 6 result (2026-12-19).** Migration `20261220200000_team_leagues_stats_min_games` (one nullable column
`Tournament.leagueStatsMinGames`; header in the file: everything survives, metadata-only `ADD COLUMN`, rollback = drop).
Module map in `src/lib/league/CLAUDE.md` ("Public league pages and statistics"); QA checklist `docs/qa/team-leagues.md`;
user guide `/help/leagues` (DE / EN, other locales English with a note, like `/help/offline`).

- **Built.** League plan on the public season page (`season-hub.ts`: tree by parent division, leader, rounds counted,
  next match day, promotion / relegation links); division page (`/division`: table + crosstable, tiebreak abbreviations
  with full names, zones + legend, deduction / unconfirmed / official / struck notes, progress table, match days);
  match card (`/matches/[matchId]`); team page (`/teams/[teamId]`: place, squad statistics, fixtures, iCal links);
  club page extended (teams across divisions, venues, fixtures, statistics); statistics (`/statistics` per division,
  `/public/events/[slug]/statistics` per season, a club's on its page); JSON twins of each (`Cache-Control: public,
  s-maxage=60, stale-while-revalidate=300`, the MCP catalogue lists them); kiosk "Match day" view and zones / notes /
  tiebreak legend in the kiosk standings; reports `league-top-scorers` and `league-team-season` (HTML + Excel) and zones
  in the standings report; chrome tabs "Division" / "Statistics" for league divisions only; the Phase 5 gaps (held
  results on the DWZ preview, profile, profile export, rankings SQL, bracket ranking, "rounds played"; the club admins
  panel in the club directory).
- **Decisions where the plan was silent.**
  - Statistics count games at the board with the effective score; forfeits stand apart (won / lost) and are neither
    games nor points; an empty seat is the seated player's forfeit win; byes and NOT_PLAYED never count; appearances =
    games + forfeit wins; performance follows the DWZ rule (played games, rated opponents; the played result, not an
    official score); struck matches (§ 8 (2)) and knockout tiebreak sub-rounds are out. Each rule is in the footnote.
  - The public statistics read only the boards of the matches the public table counts (held back = absent; released =
    counted, footnoted). The reports read the director's view (every entered result, unconfirmed footnoted) so they
    match the standings on the same printout.
  - Minimum games for the percentage list: the division setting, else ceil(rounds counted / 2); a season or club list
    uses the default over the most rounds any division counted (divisions may differ in size).
  - One person across divisions or a club's teams: squad entry first, then `isSamePerson` within identity / name
    buckets (no N² over the season); a moved-out row counts under its person. A player whose profile is erased
    (`profileConsent OPT_OUT`) is dropped from the aggregate lists and anonymised in squads.
  - Lineup names on a match card: a division without lineups always; a lineup division once boards exist and either
    `leagueReleaseLineups` is on or a result of the match is public. A held match shows no score, no results, no names.
  - The squad on the team page = the roster by board, then substitutes who actually sat for the team; never the
    `SquadEntry` list (registrations are not public).
  - The club page shows the club's website (http / https only) and its venues without the internal note; never contact
    data or the ZPS code. Its h1 is now the club name.
  - Only single-table divisions get the table on the division page; a pipeline or grouped division links to the
    standings page, a cup to the bracket. Every league URL answers 404 for a tournament outside a league season.
  - Sitemap: the app's sitemap enumerates no tournaments or events, so nothing to add; robots unchanged.
  - Kiosk match day: the first unfinished round with a match still to play (not decided, not postponed), else the last
    unfinished, else the last completed; `?round=` overrides.
  - Offline: a division's own pages and JSON work on the LAN; the season-wide pages (league plan, season / club
    statistics, club page) show the "online only" notice and their JSON answers `OFFLINE_UNAVAILABLE` (feature
    `leagueSeasonPages`, one seam `components/league/public/online-only.tsx`). The `/public/**` and `/api/public/**`
    LAN rules already cover the new routes; `/help/leagues` added as PUBLIC_SITE.
  - Badges keep reading every entered result (written once at completion, an approval does not re-sync them).
- **Query counts** (pinned in `src/lib/league/__tests__/public-pages.pglite.test.ts`, a 4-team division): statistics 2
  (constant in divisions, teams and players); match card 3; team page 18; division page 23; league plan 5 + 6 per
  division with a table. None grows per team or per player.
- **Tests.** `player-stats.test.ts` (crafted: forfeits, byes, substitutes, a player in two teams, official score,
  withdrawn team, struck matches), `player-stats-real-seasons.test.ts` (Phase 1 real seasons replayed: each team's players'
  points + forfeit wins equal its board points from the fixture), `public-pages.pglite.test.ts` (pages, JSON, privacy per route, query counts, offline
  answers), `table-surfaces-agree.pglite.test.ts` extended (every report status × both release flags: division page,
  JSON, statistics, match card, team page agree with the dashboard table), server-page tests of the new pages, render
  tests, kiosk snapshot tests, `league-reports.test.ts`, the guide test; e2e `public-pages.spec.ts` and
  `end-to-end.spec.ts`. Characterization snapshots updated only by the new column, the team types' stats field and
  the two new report types (non-league output unchanged); explained in the commit messages.
- **Still open (whole feature).**
  - Zones in the crosstable report and the two-column standings HTML; zone markers only in the single-table reports.
  - The kiosk header shows the tournament's current round while the match-day view may show another round.
  - No kiosk e2e for the match-day view; axe was not run on the new pages in a browser (the component harness covers
    roles and labels only).
  - The league plan's leader of a multi-stage division reads the whole-tournament standings.
  - `./e2e/run.sh --profile offline` did not run: its precondition needs the Playwright Chromium build 1255 (only the
    headless shell of that build is installed here). The sync driver ran (13 passed).
  - A league HTML page for a non-league / draft division answers 200 with Next's 404 fallback when streamed (the
    `[slugOrId]` segment has a `loading.tsx`), like the other public pages; the JSON routes answer a real 404.
  - e2e does not cover `leagueReleaseLineups: true` on the public card or an official score on the public card (unit and
    PGlite tests do).
  - From the earlier phases: fines / protest ledger, PDF match report, central round weekends with a distinct host,
    nuLiga import, region-wide weekly schedule (listed under "Later"); the official DWZ engine remains unverified
    against the DSB evaluation; the offline binary carries no captain accounts or postponement requests.

### Phase 6 review fixes

Review of Phase 6 (2 major, 9 minor findings) plus two items found after merging master. Every finding was checked
against the code first; all held.

- **M1 — a one-sided lineup made its players public.** `materialiseSquadEntries` writes Player / TeamMember rows when
  the FIRST side submits; the team page, players tab / JSON, player page / JSON, push targets / follows, profile
  aggregates, the public audit (TEAM_UPDATED carried the lineup's names) and the board views listed them at once.
  Rule (`src/lib/league/public-lineup-players.ts`): in a lineup division a player is public only through a board whose
  names are public (`matchLineupsPublic` in `report-display.ts`: both lineups in → boards exist, and
  `leagueReleaseLineups` on or a result of the match public; a held match never). Applied on the team page / JSON
  (squad from the visible players; no roster "Board" column in a lineup division, its footnote says whose lineup is
  listed), players tab, `players.json` / `tournament.json`, player page / JSON / metadata (404), push targets and
  follows, public profile aggregates (`publicView`), public pairings page / JSON, kiosk pairings and bracket
  (`lineupsHidden`, "Lineups not published yet."). The audit registry redacts `lineup` of TEAM_UPDATED in the
  public view. Not changed (documented weak signals): player counts in the chrome, event and landing counts, a
  team's average rating (from its members), the games page (only with broadcasts, which a lineup division has
  none of before play). The captain view was checked: it shows the opponent's lineup only per `opponentLineupVisible`.
- **M2 — place and leader where the table lives elsewhere.** One helper `src/lib/league/division-table-scope.ts`
  (`divisionTableWhere`: `division` / `groups` / `stages` / `bracket`; `loadDivisionTableWhere` one stage query for
  many divisions). Team page and `team.json` name a place, the league plan and `league.json` a leader, only for
  `division`; otherwise `tableWhere` says where and the page / plan link to the standings.
- **m1 — division pages offline.** New nullable column `Tournament.remoteLeagueSeason` (migration
  `20261220210000_team_leagues_offline_season_fact`, additive, catalog-only, rollback = drop column): the binary's copy
  of "a division of a league season", written by the checkout import (single and event checkout, and a re-take) from
  the sync payload's new optional `sync.leagueSeason` (set only then; unknown to an older binary — the outer object is
  not strict; ignored by a server). Classified `server` in `sync-columns.ts`, `target` in `backup-fields.ts`,
  non-cloneable, globally omitted on Tournament like the remote link (pinned tests updated). One predicate
  `inLeagueSeason` (`src/lib/league/season-fact.ts`: event kind, or the fact) replaces `isLeagueSeason(t.event)` at
  every division gate: the table rule (`tableRuleOf`), public division loader, chrome tabs, kiosk match day
  (`loadIsLeagueDivision` takes the fact from the row it already holds — no offline seam), league reports and their
  availability, Excel, dashboard pairings / teams. The season pages stay online only.
- **m2 — kiosk header round.** A league division's header names `loadMatchDayRoundNumber` (the match-day view's own
  `pickMatchDayRound`), every other tournament the highest paired round as before.
- **m3 — performance.** The club page and `club.json` read only the club's teams' matches in the club's divisions
  (`loadClubStatsInput`, `teamIds` filter); `loadSeasonHub` reads the rounds of every division in one query and the
  stage scopes in one, and runs the leaders' standings 4 at a time; the season statistics lists are paged, 50 a page
  (`?scorers=` / `?percentage=`, `pages` in the JSON, ranks of the whole list; a club's lists stay whole).
- **m4.** The query spy counts every model (`Prisma.ModelName`); it had named a non-existent model and missed the
  stage reads. Re-pinned: division page 24, team page 20, match card 3, statistics 2, league plan 6 + 4 per division
  with a table; a test adds two teams with three players each and gets the same counts.
- **m5 — club venues.** Decision: no public flag. The public club page and `club.json` list only the club's venues a
  public fixture of the season is played at (the effective venue of `effectiveMatchFacts`); the website rule
  (http / https only) is applied in the loader, so page and JSON agree.
- **m6 — statistics.** A game played at the board that an official score made a forfeit counts as an appearance (once);
  drawn forfeits are shown ("+w / =d / −l"); best per board is keyed by person; a club's minimum games follow the
  divisions its teams play in.
- **m7.** Public fixture JSON carries no `reportStatus` (only `awaitingApproval` / `unconfirmed`); the dashboard keeps it.
- **m8.** `generateMetadata` of the division, statistics, team and match pages answers `{}` where the page 404s
  (not a league division, unknown team / match); the soft-404 rendering is unchanged.
- **m9 / tests.** `public-review-fixes.pglite.test.ts` (M1, M2, m1 checkout round trip, m3, m5, m7, test copy and an
  individual tournament inside a season on every league route), `league-pages.pglite.test.tsx` (division, team, match
  pages rendered against the real loaders on PGlite, both release-flag settings; m8), kiosk page / match-day tests
  (m2), `player-stats.test.ts` (m6), `league-report-zones.test.tsx`, e2e forbidden keys `zps` / `userId`, the sync
  spec 5b (a division taken offline: JSON, pages, league tabs, kiosk match day) and a kiosk UI spec with axe.
- **Open list items closed:** zones in the crosstable and the two-column standings reports (`report-zones.ts`, one rule
  with the standings report); the kiosk header round; a kiosk e2e for the match-day view (with axe); the league
  plan's leader of a multi-stage division; the offline profile e2e precondition (Chromium installed).
- **Merge items.** The integration snapshot "SWISS_TEAM: round 1 with a team bye, then round 2" was stale: its diff is
  only the branch's new TeamPairing / BoardPairing columns (96 inserted lines, none removed); updated.
  `tsc --noEmit` on the default heap: no pathological type on the branch — master alone needs ~3.76 GB live heap,
  the branch adds ~10 % (more files, a larger generated client, larger locale bundles, tests). CI's ~2 GB default
  heap already fails on master. `npm run typecheck` now runs tsc with `--max-old-space-size=6144` (CI and
  `deploy.sh` both call it).
- **Found by the gate.** The dashboard pairings / teams pages had the season fact spread into a Prisma `include`
  (a scalar there is not a valid include): they read the event relation and `omit: { remoteLeagueSeason: false }`
  now, like the reports page and the Excel export. The bulk Excel cap counted the two league reports for every
  tournament (the hosted e2e `excel-bulk-sheet-names` expected 19 for a two-round Swiss and got 21): they count only
  for a league division (`maxExcelBulkEntries(rounds, { leagueDivision })`), so a non-league tournament keeps
  11 + 4 × R. The offline-profile e2e ran for the first time on this branch: the league specs that drive online-only
  features (squad lists, captain accounts, postponement requests, season pages) are listed in `e2e/offline-profile.ts`
  with their reasons; `season-flow` and `review-fixes` run in the profile.
- **Still open after the review fixes.** The weak count signals of M1 above; axe on the public league pages in a
  browser beyond the kiosk; e2e of `leagueReleaseLineups: true` on the public card (unit / PGlite tests cover it);
  the earlier phases' items (fines / protest ledger, PDF match report, central weekends with a distinct host, nuLiga
  import, region-wide schedule; official DWZ engine unverified; no captain accounts or postponement requests offline).

### Final review fixes (2026-12-20)

The whole-branch review found 4 blockers, 7 major and about 40 minor findings. Each blocker and major was reproduced
by a failing test before the fix.

- **B1** public audit feed: captain report rows hidden or reduced to `{ report, roundNumber }`, `directorRemark` /
  postponement `reason` / officials' ids redacted (`redact.ts`, `query.ts` `PUBLIC_HIDDEN_REPORT_TYPES`).
- **B2** a lineup division grants no foreign-arbiter READ_ONLY tier (`READ_ACCESS_TOURNAMENT_SELECT`); read-only
  surfaces carry only public remarks.
- **B3** (changed on 2026-12-30: whoever creates a club is now its first admin and a member, docs/plans/club-rating.md
  "Club area"; the rest stands) club admins: creating a club appoints nobody (the owner's own appointment answers 403
  `clubAdminsByAdmins`; the admin tier appoints the first admin). A club admin reaches a team, its officials and the
  club's squad list of a season only where the division's director ticked **"club admins may manage this team"**
  (`Team.clubAdminsDelegated`, team club dialog). Changing or clearing a team's club ends the delegation and revokes
  the grants the club side made (`club-delegation.ts`). Squad rights end with the season's rollover.
- **B4** Portal64's hard-coded pairing tables (modes 8 and 1048576) removed from the goldens and the oracle;
  see the diff-findings document.
- **M1** a captain's lineup that waits for the director (open blocks) creates no Player from a PENDING / REJECTED
  entry; a materialised Player never gets the entry's e-mail.
- **M2** invitations: an existing password account accepts only once its address is confirmed
  (`User.addressConfirmedAt`, stamped by a mailed password reset or an invitation-created account; 409
  `inviteConfirmAddress`), and the scoped league grants refuse a session signed in before that (401
  `officialSessionStale`, `signedInAt` in the JWT; API tokens are revoked by the reset anyway).
- **M3** profile erasure anonymises squad entries and renames lineup seats (`erasure.ts`), also on a re-applied
  offline push.
- **M4** "Update from SWT" of a league division asks first: the explained confirmation `SWT_OVERWRITE_LEAGUE_DATA`
  names the match facts, lineups, reports and postponement requests it would drop; match facts are carried over to
  the same pairing (round, home, away).
- **M5** six (not five) future-dated migrations restamped (below).
- **M6 / M7** Portal64 standings waived per `(season, team, column)` cell, unlisted and vanished differences fail;
  every golden stores `meta.inputsSha256` of its generated inputs, checked in the normal test run.
- **Minors** fixed: MCP `get_round` carries `reportStatus` / `officialResult`; captain page passes `grantEnded`, no
  `submittedById`; club-admin squad DELETE takes the deadline / PENDING rules; SQUAD_MAX_ROSTERS names clubs to the
  director only; report mail throttled per match; admin user DELETE 400 for an owner of events / league clubs; score
  stages, the strike set, the kiosk ticker and match-day round, and `loadCompletedRounds` honour the public view;
  DWZ export notice; dashboard board performance without struck matches, with official results; a season with league
  data stays a season; stale `squadEntryId` linked by person; dead exports and the key `leaguePublic.matchCardTitle`
  removed; one definition of the awaiting-approval statuses and of "every board has a result"; the guides corrected.
- **Minors left open**: struck matches are not yet marked on fixture lists, the match card, the public team page and
  the kiosk match day (the tables and crosstables mark them; UI on four surfaces); the three per-player "a game
  counts" rules (predates the branch); invitation mail as a relay (rate-limited, after B3 only a director or a
  delegated club admin invites); `npm run typecheck` needs a 6 GB heap.

**Migration timestamps (M5).** Renamed with `git mv`, same order, all ≤ 2026-12-20 and after master's newest:
`20261221090000` → `20261220160000` (postponement_open_unique), `20261222090000` → `20261220170000` (squad_lineups),
`20261223090000` → `20261220180000` (captains), `20261224090000` → `20261220190000` (report_fixes),
`20261225090000` → `20261220200000` (stats_min_games), `20261226090000` → `20261220210000`
(offline_season_fact). An environment that had applied the old names (only the branch's throwaway databases)
must rename `_prisma_migrations.migration_name` or be recreated.

**New migrations (additive).**
- `20261220220000_team_leagues_club_admin_delegation`: `Team.clubAdminsDelegated BOOLEAN NOT NULL DEFAULT false`.
  Survives: every row and value; every existing team reads as not delegated. Lock: catalog-only ADD COLUMN with a
  constant default, ACCESS EXCLUSIVE on `Team` for milliseconds (waits behind a long transaction on `Team`).
  Rollback: `ALTER TABLE "Team" DROP COLUMN "clubAdminsDelegated"`.
- `20261220230000_user_address_confirmed_at`: `User.addressConfirmedAt TIMESTAMP(3)` nullable, no default, no
  backfill. Survives: every row and value; existing accounts read as not confirmed until their next password reset
  (only league invitations into an existing password account read it). Lock: catalog-only, ACCESS EXCLUSIVE on
  `User` for milliseconds. Rollback: `ALTER TABLE "User" DROP COLUMN "addressConfirmedAt"`.
- Classification: `Team.clubAdminsDelegated` is `skip` in backups (re-applied on a restore onto the same team and
  club), server-kept on a push, blanked in a copy, carried by a rollover only with the officials; `User` is not
  in a sync payload or backup.

**Rollback order.** The drop scripts in the migration headers hold only **in reverse order** (newest first):
`20261220170000` (squad_lineups) drops `LineupSide`, used by `20261220180000` (captains: `ResultDispute.raisedBySide`,
`TeamPairing.reportedSide`); `20261219200000` drops `LeagueClub` / `ClubVenue`, referenced by the later migrations' foreign keys
(the match facts of `20261220090000`, the squad and officials tables).

**Later (listed, not built here):** fines / protest ledger and circulars, PDF match report, central round weekends
with a host distinct from the home team, nuLiga import, region-wide weekly schedule.

## Taken from Portal64

The `portal64` project (a sibling checkout: the PHP league portal of several German federations) is the second reference besides
nuLiga and the Bundesliga site, and the oracle of the differential harness (branch `team-leagues-portal64`,
`scripts/portal64-oracle/`, findings P1… in `team-leagues-diff-findings.md`). No Portal64 source is copied. Its
league rules enter the phases as follows:

| Portal64 concept | Where | Phase |
|---|---|---|
| Point deductions per team (`strafenMP` / `strafenBP`) | `TeamPenalty` (team, match points, board points, reason, date); applied in `rankTeamStandings`, shown as a footnote in every table | 2b |
| Per-league scoring: match points for win / draw / loss / loss by forfeit; "buli" mode (own board points against half the boards) | division options beside `pairingsAccordingTo`; default unchanged | 2b |
| Relegation count depends on teams coming down from above and on the division's target size (`cntDown` "at least N", `cntDownFromUpper`, `cntSize`) | `planSeasonRollover`: `relegationSlots` as a minimum, `targetSize` per division | 2b |
| Fractional / tied promotion and relegation places become playoff spots; a playoff league decides (`Stichkampfstaffel`) | zone marker `PLAYOFF`; `playoffDivisionId` (a small division or KO of the season); tiebreak "playoff decides" reads its result | 2b |
| Withdrawn teams always rank last | division option (on in the league presets) | 2b |
| Tiebreak "mini-table among the tied teams" (`SpU`) and Berlin count over half the boards (`BW2`) | team tiebreak parameters, if the oracle comparison shows leagues need them | 2b |
| Results before a withdrawal stand (Portal64 credits them; finding P7) | `Team.withdrawnAfterRound`: set when the team is withdrawn (default: the latest completed round, the PATCH may name another), the credit cutoff of every table; the inference from the last appearance stays the fallback for rows without it | 2b |
| SVW WTO § 15 (6): board points of forfeit wins deducted where title, promotion or relegation are at stake (`checkByes`; P8 / F4) | division option `leagueForfeitDeduction`, final table only, following the regulation text (not Portal64's deviations) | 2b |
| Draw numbers (`Los`) fix the Berger positions; custom pairing tables per league; flags: central last round, swapped rounds | division schedule options on the Berger generator; `Team.drawNumber` (today: starting rank) | 3 |
| Match day: central round (`isZentral`) with its own venue; team venue (`Spiellokal`) | `hostClubId` / venue per match, a round flagged central moves all its matches | 3 |
| Postponement date per match; comment of the club and of the director | `postponedFrom`, `clubRemark`, `directorRemark` on `TeamPairing` | 3 |
| Participation confirmation and deadlines (`TeilnahmeBestaetigt`, `Teilnahmeschluss`, `Meldeschluss`), late player registration | season deadlines; team `participationConfirmedAt`; squad additions after the deadline need the director | 4 |
| Roster with validity (`von` / `bis`, `abgemeldet`), guest players with a quota, a player in at most N rosters | `SquadEntry.validFrom` / `validUntil`, `isGuest`; season options `guestQuota`, `maxRostersPerPlayer` | 4 |
| Lineup observers: board order, nobody too high, empty boards last and forfeited, no duplicate, already played that day, lock-in after N higher-team games, forfeit cap per player (`maxByes`) | rule keys of `src/lib/league/lineup-rules.ts`, each switchable per season; tested against the recorded Portal64 answers | 4 |
| "Result played" and "official score" per board (`ErgAnzID` / `WertAnzID`) | `BoardPairing.officialResult` (nullable override by the director; standings count it, DWZ export counts the played one) | 5 |
| Who reported and when (`werHatGemeldet`, `Meldezeitpunkt`), entry window for the captain | audit trail of the match report; built per division as `leagueEntryWindowHours`, a late entry is flagged, not refused | 5 |
| Release flags (`isFreigegeben`, round publication) | built per division: `leagueReleaseResults` (public fixtures) and `leagueReleaseLineups` (the captains) — Phase 5 result | 5 |
| Captain and mail recipient per team | `TeamOfficial` roles `CAPTAIN`, `DEPUTY`, `MAIL_RECIPIENT` | 5 |
| Home has Black on odd boards; board swap for cups | already `colorForHome` / `allBoardsSameColor`; verify against the oracle | 3 |

Not taken: the nested-set league tree (the `parentDivisionId` tree is enough), the ELOBASE export (the DWZ XML export
exists), result e-mails per federation.

**Phase 2b — league regulations (after the Phase 2 review).** The rows marked 2b: one additive migration
(`TeamPenalty`, scoring and regulation columns on `Tournament`, `targetSize`, `playoffDivisionId`), the pure options
in `src/lib/tiebreak/` and `src/lib/league/`, the settings UI, regulation presets (SVW, Hessen, NRW, Bundesliga) that
set scoring, tiebreak order and options together, the offline / backup classification of the new columns, and the
Portal64 marker comparison wired to `divisionZones`.

*Result (2026-12-19).* Decisions taken while building it:
- **Scoring**: one definition, `teamScoringRule` in `src/lib/team/bye-points.ts` (`TeamScoringSettings` → `TeamScoringRule`:
  win / draw / loss / forfeit-loss values, the "buli" outcome against half the boards). Standings, progress table,
  tiebreaks, the bye choices and the Swiss team engine's history all score through it. Overrides apply to the
  match-point systems only (the settings schema refuses them under 1-½-0, and an order other than win > draw ≥ loss ≥
  forfeit loss).
- **Penalties** (`TeamPenalty`: match points, board points, reason, decision date, optional first round shown) change
  only the team's own totals (`TeamContext.totalsAdjustment`), not its opponents' Buchholz / Sonneborn-Berger;
  footnote in the dashboard, public, kiosk and Excel tables. CRUD `/api/tournaments/[id]/team-penalties`, audited as
  TEAM_UPDATED; panel on the team page (team round robin / team Swiss).
- **Withdrawn last**: the active and the withdrawn teams ranked apart, ranks continued.
- **§ 15 (6)**: only the final table (every round completed, no round open, no stage scope); at each deciding border
  (title, promotion places, the relegation places left after withdrawn teams) the teams above lose forfeit board
  points beyond boards / 2 + ½ only if that brings them level with the best team below, and only so far; the table is
  then ranked again. Marked in every table with a footnote.
- **Mini-table** (P13): a parameter of TEAM_DIRECT_ENCOUNTER (`miniTable: true`; no enum migration): the tied group
  ranked by the sums of match points, then board points, of their direct matches, only when every pair met.
- **Play-off places** (P14): `promotionPlayoff` / `relegationPlayoff` flags; the PLAYOFF marker (`ZoneMark.playoff`);
  the rollover reads the play-off division (`playoffDivisionId`, same season, chosen in the Ligenplan): its promotion
  places, else its single rank 1 (a team knockout: the bracket's winner) win; a team is matched by club and number,
  else by name; `PLAYOFF_UNDECIDED` otherwise. A play-off division is not copied into the next season.
- **Target size**: `targetSize` makes the relegation places a minimum: a division above it next season relegates more
  teams from the bottom, top division first, cascading (`extraRelegations` in the plan); the promotion check counts
  against it; below it is a notice (`BELOW_TARGET`).
- **Presets** (`src/lib/league/regulation-presets.ts`, POST `/api/tournaments/[id]/league-regulation`, picker in the
  Ligenplan): SVW and Bundesliga follow the regulation texts quoted in the findings; Hessen and NRW are read from
  Portal64's per-federation `Tabelle.php` and are flagged unverified in their help text.
- **Oracle**: compared under the real settings; closed P5, P6, P7, P9 (one unverifiable group left), P10, P13, P14;
  P8 left in 7 seasons where Portal64 departs from § 15 (6) (findings doc, "Phase 2b status").

*Phase 2b review fixes (2026-12-20).* The Fable review (5 major, 12 minor) and what was decided:
- **Final table, one definition** (`src/lib/league/final-table.ts`): every round of the division exists, every match is
  decided (the played-matches rule of Phase 3 counts; an open postponed match means not final), and the requested
  round, if any, is the last one. § 15 (6) reaches every surface through `calculateTeamStandings` — dashboard, public,
  kiosk, Excel standings and crosstable, the crosstables, the progress table, the prize list and the rollover show the
  same table, the deduction marked "*" and named in a footnote.
- **`withdrawnAfterRound`** is stored only when the director names a round (the withdraw dialog; a league division
  pre-selects the team's last round with a result, the choice stays explicit; correctable later). Nothing named =
  the inference from the last appearance, as before for every tournament. P7 is closed only for a stored round.
- **Club contact data**: the club's creator and the admin tier only; Phase 5 adds `ClubOfficial`.
- **§ 15 (6) at the title**: a division option `leagueDeductionTitle`, off in every preset (the WTO names the title but
  not which first place is one; Portal64, the SVW's former practice, deducts only at promotion / relegation borders —
  an open question for the SVW). The play-off places are deciding borders; the deduction targets the team with the most
  board points below the border. Migration `20261220150000_team_leagues_deduction_title` (one additive column).
- **Oracle**: OpenPairing's own § 15 (6) result per residual season is pinned in `expectations.json` (title option off
  and on); Portal64 deducts in 20 seasons, OpenPairing agrees in 14 (16 with the title option, which then also deducts
  in 135 / 182 / 221).
- **One scoring definition** for the pairing view's display scores, the preview, the not-yet-met round, the direct
  encounter's forfeits and the bye's engine score. "Points before the round" = the points the teams are paired on,
  without deductions (the engine's view). The SWT export names custom match points, the half-the-boards outcome,
  deductions and § 15 (6) in its notes (the format cannot carry them).
- **Presets**: rounds with results and a bye reset are explained class-i blocks; the settings PUT's rules apply; the
  public slug is revalidated; dialogs instead of `window.confirm` (also club, venue and deduction removal); HESSEN / NRW
  marked unverified in the option list.
- **Penalties**: the whole table of a single-stage division or stage 0 of a pipeline; no match points under 1-½-0 (a
  board-point deduction lowers the primary score there); `fromRound` bounded; negative values refused in backups;
  copied by a test copy with rounds.
- Also fixed: a play-off division that is a division of the season (refused; rollover guard), the rollover's
  relegation-target and club-block bookkeeping, the mini-table's "every pair met evenly", the Berlin count guard, the
  deadlock window of two division PUTs (season rows locked first), the bye-points field scoring with the division's
  own match points.

## Offline binary

The split: match-day operation and per-division sync work offline; the captain workflow and season administration
stay online.

| Offline (binary, venue LAN) | Online only |
|---|---|
| Running a division's round or a single match: per-match lineup, board results, standings, match card | Captain / club accounts, invites, confirm / dispute between two clubs |
| Sync of one division (a division is a tournament): match facts and lineups travel with a push | Squad lists across a club's teams, lock-in (Festspielen), promotion / relegation, season rollover |
| Lineup check limited to what one division can judge (board order, minimum players), with a notice that cross-team rules are verified after sync | Postponement requests, e-mail |

Per phase (conventions: `src/lib/offline/CLAUDE.md`):

- **Phase 2:** classify every new model and column in `sync-columns.ts` (season / club / official models: kept online;
  division columns on `Tournament`: carried) and every new route in `lan-routes.ts` (season and club admin: not from the
  LAN). The pinned tests `sync-columns.test.ts` and `lan-routes.test.ts` must pass.
- **Phase 3:** `scheduledAt`, venue, host, `postponedFrom`, `reportStatus` on `TeamPairing` are carried by a push; a
  venue is carried as a snapshot (number, name, address) so an offline division needs no club tables. Postponement
  requests are online only; offline the arbiter sets the date directly.
- **Phase 4:** `MatchLineup` is carried. The squad entries a division needs are carried as a read-only snapshot;
  offline validation runs the single-division rules, and the server re-checks the cross-team rules when the push
  arrives, reporting violations as explained blocks to the director (the push itself is not refused).
- **Phase 5:** captain routes are `session` routes online and absent from the LAN table; offline the arbiter enters
  lineups and results, which arrive online as `APPROVED` by the director who pushed (league-mode divisions; an
  offline approval settles the open captain disputes).
- **Phase 6:** public league pages of a synced division render offline from the carried data; season hub, club pages
  and cross-division statistics are online only.

## Tournament types

League mode applies to the three team types (`RR_TEAM` the default division; `SWISS_TEAM` lower leagues;
`KNOCKOUT_TEAM` cups, single elimination). `SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT` are excluded: they have no teams,
so no club, lineup or captain. Classification only through `src/lib/tournament-types.ts`.

## Verification

- Phase 1: `RUN_SLOW_TESTS=1 npx vitest run src/lib/tiebreak` — every real season reproduces its published table, or
  the difference is recorded as a finding with its rule.
- Each phase: `npm run lint`, `npx vitest run src/lib/league src/lib/team src/lib/tiebreak src/app/api`, the i18n
  parity test, and one e2e spec per workflow on a throwaway DB (`./e2e/run.sh --start-dev -- <spec>`).
- Offline: `./e2e/run.sh --profile offline` after Phases 3 and 4, and `./e2e/run.sh --driver sync` with a league
  division (lineups and match facts survive a push; a cross-team lineup violation surfaces after sync).
- End to end (Phase 5/6): seed a season with two divisions and three clubs; as captain A submit a lineup and results,
  as captain B confirm, as director approve; check the public table, match card, team page and iCal; postpone one
  match and enter the next round; run the rollover and check promoted / relegated teams.
- Final Fable review of the whole branch before merge.
