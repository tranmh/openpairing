# Port the SVW WTO league rules onto master's team-leagues

## Context

Two league implementations exist. `origin/master` (9a6b14b2) holds the merged **team-leagues**
feature ("A": plan `docs/plans/team-leagues.md`). The local branch `feat/league-seasons` ("B",
9 commits, not pushed) implements the same domain on a different model; a trial merge gave
128 conflicts and duplicate tables (`LeagueClub`, `EventKind`, `TEAM_BERLIN`). The user chose:
port B's rules onto A's model, SVW WTO (Fassung 28.06.2025) decides every conflict, do not ask.

A is the base and stays as designed: season = `Event`, divisions with `parentDivisionId`,
organizer-wide `LeagueClub` + venues, **one ranked squad list per club and season**
(`SquadEntry`), `MatchLineup`, captains as **accounts** (`TeamOfficial`, invitations), report
state machine on `TeamPairing`, `PostponementRequest`, regulation presets, zones, § 15 (6)
deduction in `calculateTeamStandings`, strike rule, Portal64 oracle (`scripts/portal64-oracle/`).

B is the rule reference only. `feat/league-seasons` is **not merged**; it stays as a local
branch. Dropped from B (A has an equivalent): magic-link captain area, `TeamResultSubmission`,
`RosterChangeRequest`, per-team roster flags (`TeamMember.isReserve/isGuest`), season-scoped
clubs, B's zones / deduction / Berlin tiebreak code, B's 16 migrations.

## What A lacks against the WTO (from reading A completely)

| WTO | A today | Port |
|---|---|---|
| § 12 (1) team list ≤ 16, first 8 (= boards) are regulars | no size limit, regulars unlimited | squad rule |
| § 12 (3) at most two teams, regular in one, reserve only in a higher team | substitute may play anywhere; regular of N may play in every higher team; `squadMaxRosters` counts clubs, off | `SquadEntry.reserveTeamNumber` + rules |
| § 12 (3) festgespielt after 3 | `Event.squadLockInAppearances`, off, per season | per division, default 3 |
| § 12 (2) late entries until the third-last round, with approval, clubs informed | only a date (`squadDeadline`); no mail | window modes + mail |
| § 12 (1) top two boards among the five highest rated (Ober-/Verbandsliga) | missing | squad rule, off by default |
| § 7 Spielgemeinschaft, not promoted | missing | second club on team |
| guests (Frauen § 17 (2): 2 per match; else none) | per-match quota only | per-list maximum, default 0 |
| § 13 (1) e home captain reports, result stands | default EITHER; always needs the opponent's confirmation | report mode, default DIRECT + HOME |
| § 13 / § 15 a wrong lineup is played and sanctioned afterwards | captain's violation holds the lineup, no boards until the director accepts | WARN mode: boards built, findings stored + mailed |
| § 8 (2) ≥ 50 %: remaining matches lost by forfeit | "0:0 entry by hand" | automatic, reversible |
| § 8 (2) < 50 %: struck | struck in tables (on only via preset); open matches of a struck team may hold rounds | default on; struck matches never hold a round, writes refused |
| § 11 (3) withdrawn team relegated, lower league one more | uses up a relegation slot, only when slots > 0 | additional, always |
| § 11 (4) declined promotion: Nachrücker → one relegated fewer → 2nd Nachrücker | substitute only, else place free | full sequence |
| § 11 (1)(2) relegation depends on teams coming down | `targetSize` + minimum; no maximum, no teams from outside | `relegationMax`, rollover input |
| § 14 (6) last round not postponable; not past the next round | only "earlier only" / notice days; no mails | two blocks + mails |
| § 15 (6) "Titel, Auf- oder Abstieg" | title border off ("open question") | on |
| § 15 (2) Berlin over the direct encounters | summed over all matches unless the preset parameter is set | preset + tiebreak-only preset aligned |
| each season the team is entered again | `participationConfirmedAt`, director only | captain / club admin may confirm |
| defaults | every league rule off unless the SVW preset is applied by hand | SVW WTO is the default of a new division |

Also from B, not WTO: review of placements with free moves at rollover, squads carried into the
next season (with e-mail), curated MCP tools, "My team" discoverability, parity families
(roster, festgespielt, window, guests, relegation, forfeits) that A's oracle does not cover.

## Decisions (WTO wins; taken without asking)

- **Radical changes to A are allowed**: team-leagues is deployed but nobody has used it. So
  where A contradicts the WTO it is changed in place, not kept behind a switch: existing
  league rows are updated to the WTO values by the migration, superseded columns are dropped,
  behaviour changes without a compatibility mode. A's migrations themselves are deployed and
  are never edited; changes come as new migrations on top. Non-league tournaments stay
  byte-identical.
  - "A regular of team N may play in every higher team" and "a substitute may play anywhere"
    are removed (not switchable): eligibility is the team list only.
  - `Event.squadLockInAppearances`, `squadMaxRosters`, `squadGuestQuota` move into the
    division rules (values copied by the migration) and the three columns are dropped;
    `SQUAD_MAX_ROSTERS` (counts clubs) is replaced by `SQUAD_TOO_MANY_TEAMS`.
  - `TEAM_BERLIN` without a parameter means the direct encounters (§ 15 (2)); "all matches"
    becomes the parameter `{allMatches: true}` (used by the BUNDESLIGA preset if it needs it).
  - Captain lineup violations no longer hold the match by default (WARN).

- **Captains stay accounts** (A). The WTO is silent; A's model is the merged, stricter one.
  A club admin names captains only with the director's delegation (A) — unchanged.
- **Team list on the club list**: a `SquadEntry` is regular of `teamNumber` and may be reserve
  of exactly one `reserveTeamNumber` (new, must be a higher team = lower number). A pure
  reserve has `teamNumber` null and one `reserveTeamNumber`. `reserveRank` (new) is the place
  9..16 on that team's list, so each team has its own fixed order as § 12 (1) says: regulars
  by club rank, then reserves by `reserveRank`. Eligible for team M = regular or reserve of M. This gives "two teams at most, regular in one, reserve only higher" by shape.
  The same person on two clubs' lists (guest, Spielgemeinschaft) is counted across the season:
  team lists per person ≤ 2, regular ≤ 1.
- **Rule values**: lineup-time values go into A's JSON `Tournament.leagueLineupRules`
  (lock-in count, guests per match, forfeit cap, violation mode); squad rules into one new JSON
  text column `Tournament.leagueSquadRules` (A's convention, read leniently, Zod-written).
  Season-level `Event.squad*` values remain as fallback when the division has none.
- **Defaults**: a division created in (or attached to) a league season gets the full SVW
  preset; readers treat a missing value as the WTO value; column defaults that are read only
  in a league season change to the WTO (`leagueForfeitDeduction` true, `leagueDeductionTitle`
  true, `leagueReportEntrySide` HOME, `leagueStrikeWithdrawnPercent` 50, `leagueWithdrawnLast`
  true). Existing rows keep their stored values. HESSEN / NRW / BUNDESLIGA presets stay.
- **Forfeit cap**: the number the WTO names (A cites § 14 (3)); only if the WTO names none,
  the user's 2. Under WARN it is a finding, not a refusal.
- **Per-match rule failures**: only impossible lineups stay refusals (same player twice, not
  on any list of the club). Everything else follows the division's violation mode.
- Every difference to the legacy Portal64 behaviour stays listed as a waiver, never silent.

## Data model (additive; one migration per phase where needed)

| Where | New | Meaning |
|---|---|---|
| `SquadEntry` | `reserveTeamNumber Int?`, `reserveRank Int?` | reserve of that team, place on its list |
| `Event` | drop `squadLockInAppearances`, `squadMaxRosters`, `squadGuestQuota` (values copied into each division's rules first) | superseded |
| `Tournament` | `leagueSquadRules String?` (JSON: `maxSize` 16, `regularsPerTeam` = boards, `maxTeamsPerPlayer` 2, `reserveOnlyHigher` true, `changeWindow {mode UNTIL_NTH_LAST_ROUND, lastRounds 3, untilDate}`, `lateApproval` true, `guestMax` 0, `topBoards {count null, pool 5, referenceDate}`, `allowJointTeams` false, `jointTeamsPromote` false) | squad rules per division |
| `Tournament` | `leagueReportMode` enum `DIRECT` / `CONFIRM` / `DIRECTOR` default `DIRECT`; `relegationMax Int?` | report mode; relegation ceiling |
| `Tournament.leagueLineupRules` (JSON, no DDL) | `lockInAppearances` 3, `guestsPerMatch`, `violations` `WARN` / `HOLD` (default WARN), `postponeLastRound`, `postponePastNextRound` | lineup-time values |
| `Team` | `secondLeagueClubId String?` | Spielgemeinschaft |
| `MatchLineup` | `findings Json?` | stored rule findings (WARN) |
| `BoardPairing` | `withdrawalForfeit Boolean @default(false)` | forfeit written by a withdrawal |
| column defaults | see Decisions | WTO |
| `AuditEventType` | only if A's pattern (`TEAM_UPDATED` + `redactFields`) cannot carry it | — |

Migration impact (ritual, each phase): rows of non-league tournaments survive unchanged.
League rows (unused in production): divisions of a league season are `UPDATE`d to the WTO
values (short row locks on those rows only), three `Event` columns are dropped after their
values were copied. Otherwise `ADD COLUMN` nullable / constant default, `CREATE TYPE`,
`ALTER COLUMN SET DEFAULT` (metadata only), `ACCESS EXCLUSIVE` sub-second. Rollback = re-add
the dropped columns (their values are in the pre-deploy backup and in the division rules),
drop the new columns / type, restore defaults, `prisma migrate resolve --rolled-back` (newest
first, as A's plan requires). The offline binary's migration head moves, so older binaries
must update before syncing (as with every migration). Timestamps after
A's last migration `20261220230000`. Every new column is registered in the pinned tables
(`backup-fields.ts`, `validations/backup.ts`, `tournament-cloneable-fields.ts`,
`test-copy/copy-fields.ts`, `offline/sync-columns.ts` + push-apply, MCP catalogue, audit
redaction test `redact-league.test.ts`).

## Phases

Worktree `.claude/worktrees/league-wto` from `origin/master`, branch `league-wto`, separate
database `openpairing_league_wto`. Each phase: Opus agent implements → main session reviews
the diff against the WTO text → Opus agent fixes → gate (tsc, lint, `npm test`, scoped e2e) →
local commit. A's conventions hold (`src/lib/league/CLAUDE.md` on master): gate
`inLeagueSeason` + `isLineupDivision`, `requireTeamOfficialAccess` & co., block names
`SQUAD_*` / `LINEUP_*` / `POSTPONEMENT_*`, i18n namespaces `league*`, `squads`, `lineups`,
non-league tournaments byte-identical (characterization snapshots).

**0 — Groundwork.** Worktree, plan committed. Fetch the WTO PDF again, extract §§ 7, 8, 11–15,
17 verbatim into `docs/plans/league-wto-rules.md` (German text + one-line reading per
paragraph): the single reference every later review checks against.

**1 — WTO as the default.** `regulation-presets.ts`: the SVW preset sets everything in the
table above (deduction + title, strike 50, withdrawn last, report DIRECT + HOME, lineup and
squad rule values, postponement limits); `tiebreak-presets.ts` SVW aligned
(`TEAM_DIRECT_ENCOUNTER {miniTable}`, `TEAM_BERLIN {directEncounterOnly}`). Applied
automatically when a team tournament is created in / moved into a league season and has no
league setting yet (create route, event attach, rollover copy keeps the source's). Readers
(`readDivisionLineupRules`, new `readDivisionSquadRules`) default to WTO. Column defaults
migration. Division settings form (`other-division-section.tsx`): the new fields with help.

**2 — Team lists (§ 12 (1), (3), § 7, guests, top boards).** `reserveTeamNumber`,
`leagueSquadRules`; `squad-apply.ts` / `squad-store.ts`: blocks `SQUAD_LIST_TOO_LONG`,
`SQUAD_TOO_MANY_REGULARS`, `SQUAD_TOO_MANY_TEAMS` (replaces the club-counting
`SQUAD_MAX_ROSTERS` reading: counts team lists per person across the season),
`SQUAD_RESERVE_NOT_HIGHER`, `SQUAD_TOO_MANY_GUESTS`, `SQUAD_TOP_BOARDS_RATING`
(DWZ before Elo, B's `top-boards.ts` logic), `SQUAD_JOINT_TEAM_NOT_ALLOWED`. Class i (director
accepts), club admins refused, as A does. `lineup-rules.ts`: new rule `teamList` (eligible =
regular or reserve of this team; replaces "regular of N may play any higher team" when on),
`lockIn` reads the division value (default 3), joint team = entries of both clubs. Squad
editor UI (`components/league/squads/*`): reserve-team column, list-per-team view with the
16 / 8 counters, joint-team second club in `team-club-dialog.tsx`.

**3 — Changes during the season (§ 12 (2)).** Change window in `leagueSquadRules`
(`UNTIL_NTH_LAST_ROUND` default 3 — B's `roster-window.ts` rule, `ALWAYS`, `UNTIL_DATE`,
`DIRECTOR_ONLY`); after round 1 every club-side change stays PENDING until the director
approves (A's status flow; `lateEntry` stamped); a fielded entry cannot be removed (A has it).
Mail to all officials of the division on approval and to the club on rejection
(`league-mail.ts`, recipient's locale). Team officials may confirm participation for the
season (`participation` route: CAPTAIN / club admin), rollover clears it and mails officials.

**4 — Match day (§ 13).** Violation mode `WARN`: `submitLineupTx` builds the boards, stores
`MatchLineup.findings`, mails the director; `HOLD` = A's current behaviour. Report mode:
`DIRECT` (a captain's complete entry decides the match at once, the other side may still
dispute — `match-report.ts` transition ENTERED→CONFIRMED by rule), `CONFIRM` (A's), `DIRECTOR`
(counts only when approved). Findings re-checked at report time (played elsewhere that day,
forfeit cap, lock-in) and added to the stored findings. Director's match card shows them.

**5 — Team withdrawn (§ 8 (2)).** `Team` PATCH withdraw in a league division: explained block
naming the treatment; below the threshold nothing is written (A's strike) but struck matches
no longer count as open in round completion (the rows handed to the round-status rules,
`matchAwaitsReport`, force-complete) and lineup / report / postponement on them are refused;
at or above it the team's undecided matches are written as lost by forfeit (boards built
where league mode has none, `withdrawalForfeit` flagged, report APPROVED by rule) under
`lockTournamentRounds`. Reinstating resets exactly the flagged boards. B's `withdrawal.ts`
pure plan is the model.

**6 — Next season (§ 11).** `rollover.ts` planner: withdrawn teams relegated in addition and
regardless of slots; § 11 (4) sequence (B's `resolveDeclines`); `relegationMax`; input
`relegatedIn` per division (teams from outside); joint teams not promoted unless allowed;
input `placements` (director's final say per team, incl. "does not enter") and
`tieDecisions` so ZONE_UNDECIDED can be resolved in the review instead of refusing.
`rollover-apply.ts`: squads carried (`SquadEntry` copied PENDING with rank, team numbers,
e-mail), participation cleared. `rollover-dialog.tsx`: editable placements, live sizes.
New route `POST /api/tournaments/[id]/teams/[teamId]/move` (another division of the season,
neither started).

**7 — Postponement (§ 14).** Blocks `POSTPONEMENT_LAST_ROUND`, `POSTPONEMENT_PAST_NEXT_ROUND`
(class i, director accepts) in `postponement.ts`; mails on request, consent, decision to both
teams' officials and club contacts.

**8 — Oracle, tools, docs.** Port B's parity families into A's `scripts/portal64-oracle`
(roster checks, festgespielt, late-entry limit, guests per match, relegation counts, forfeits
per player, deduction scenarios) with goldens + per-case waivers in A's `expectations.json`
format; B's scenario generators are reused, `scripts/portal64-parity` is not brought over.
Curated MCP tools `postpone_team_match`, `create_next_season` (preview by default),
`move_team` on A's routes. `/help/leagues` (DE / EN) and `docs/qa/team-leagues.md` extended;
`src/lib/league/CLAUDE.md`, CODEMAP. Offline: new columns in the sync tables, squad snapshot
carries `reserveTeamNumber`, rules re-checked on push. Lifecycle e2e
`e2e/tests/api/team-leagues/wto-season.spec.ts`: season with two divisions on WTO defaults,
squad lists (17th entry, second regular team, reserve in a lower team refused), late entry
after round 1 approved, festgespielt at the third nomination, WARN lineup + DIRECT home
report, withdrawal below and above 50 %, postponement of the last round blocked, rollover
with a declined promotion and a withdrawn team, squads carried, participation confirmed.

**9 — Land.** Merge `origin/master` into `league-wto` if it moved, full gate (tsc, lint,
`npm test`, `npm run build`, league e2e, oracle tests, i18n validate), fast-forward `master`,
push `master` (the user asked for merge and push). `feat/league-seasons` is left unmerged.

## Reused code

A (base): `squad-apply.ts`, `squad-store.ts`, `lineup-rules.ts`, `lineup-apply.ts`,
`match-report.ts`, `match-decided.ts`, `postponement.ts`, `rollover.ts` / `-load` / `-apply`,
`regulation-presets.ts`, `zones.ts`, `final-table.ts`, `src/lib/tiebreak/withdrawal.ts`,
`league-mail.ts`, `auth-helpers.ts` official guards. B (logic to transplant, read from the
branch `feat/league-seasons`): `roster-window.ts`, `top-boards.ts`, `withdrawal.ts`,
`rollover-plan.ts` (`seasonFlows`, `resolveDeclines`), `results/annulled.ts` approach,
parity scenario generators, MCP tool definitions.

## Verification

- Per phase: `NODE_OPTIONS=--max-old-space-size=12000 npx tsc --noEmit`, `npm run lint`,
  `npm test`, `PORT=3047 ./e2e/run.sh --start-dev -- tests/api/team-leagues/`.
- Rules: unit tests per new block / rule next to A's; `table-surfaces-agree`,
  `officials-authz-matrix`, `redact-league` stay green; non-league characterization snapshots
  change only by new columns.
- Oracle: `npm run portal64:check` regenerates from the legacy tree (read-only, no
  `config/`); golden tests pass with every difference waived by name.
- Real seasons: `league-real-seasons.test.ts` (nuLiga SVW) unchanged or better under the WTO
  preset; a waiver that disappears is removed.
- End: `npm run build`, the lifecycle spec, i18n validate, then push.
