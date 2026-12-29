# Plan: Pre-R1 sorting — explain, offer, flag

Extends `docs/plans/pre-r1-sorting-warning.md`. Part 1 of the plan that also
covers the dashboard event switcher (`docs/plans/dashboard-event-switcher.md`).
No Prisma migration.

## Context

User report: *"The sort before the draw reuses the criterion chosen at participant
entry; it should use the default."*

Finding: there is no automatic sort before round 1. There is only a preflight
check (`checkPairingOrder`) plus the dialog button "Jetzt sortieren und
fortfahren". Both that button and the players-page button "Startrangnummern neu
sortieren" read the one persisted field `Tournament.sortingDisplay`
("Sortierung/Anzeige"). The field drives display AND seeding by design.
**Verdict: not a bug in the reported sense, but a real transparency gap with
three genuine defects behind it.** User decision: keep the single field, explain
the behaviour, offer other criteria where sensible, and flag clearly whenever
the result is not FIDE-conform.

### Defects

- **D1 – dialog does not say which criterion.** Texts said "nach TWZ" only; the
  arbiter could not see that it means the tournament's `sortingDisplay`, nor
  where to change it.
- **D2 – check ignored per-type seeding settings.**
  - `ROUND_ROBIN` / `RR_TEAM` with `rrSortOrder` = `rating` or `random`: the
    generator re-orders anyway → the warning was noise.
  - `KNOCKOUT` / `KNOCKOUT_TEAM`: the bracket is seeded per `koSeedingMethod`.
    With `MANUAL`, "sort now" **overwrote the arbiter's manual seeds**.
- **D3 – sort key omitted the FIDE title.** FIDE C.04.2 initial order (citation unverified, see below) is
  rating → FIDE title (GM, IM, WGM, FM, WIM, CM, WFM, WCM, untitled) → name.
- Minor: three disagreeing "defaults" (`schema.prisma` + Zod =
  `NAT_THEN_INT_RATING`; `getSortKey` / `getPlayerRating` fallback and the
  `PlayerTable` prop = `NATIONAL_RATING`).

## Changes

> **FIDE citation — unverified.** The rule references in this plan ("C.04.2
> initial order: rating → FIDE title (GM, IM, WGM, FM, WIM, CM, WFM, WCM) →
> name", "C.04.6" for team TPNs) come from memory; handbook.fide.com could not
> be reached by either the implementer or the reviewer. The logic keeps them,
> but no user-facing string prints an article number — the texts say "FIDE
> rules for Swiss tournaments". Verify against the handbook before citing.

### A. Type-aware preflight

`src/lib/pairing/sort-check-scope.ts` (pure, shared with the players / teams
pages) decides which checks run; `checkPairingOrder` takes the seeding
settings (`rrSortOrder`, `rrMode`) as a fifth argument. The scope follows what
each generator branch actually does:

| Type | Order check (players / teamOrder) | Board-order check | `fideRelevant` |
|---|---|---|---|
| SWISS | always | – | yes |
| WAM | always (Berger position inside the group follows `startingRank`) | – | no |
| ROUND_ROBIN | `rrMode` manual: never · scheveningen / simultaneous: always (players in `startingRank` order, `rrSortOrder` unused) · standard (and grouped stages): only `rrSortOrder === "rank"` | – | no |
| KNOCKOUT | never | – | no |
| SWISS_TEAM | always | always | yes |
| RR_TEAM | `rrMode` manual: never · otherwise only `rrSortOrder === "rank"` (`rr-team.ts` only distinguishes manual) | always | no |
| KNOCKOUT_TEAM | never | always | no |

Edge: a grouped multi-stage RR stage with `rrMode = scheveningen` actually uses
`sortPlayersByRrOrder`; the scope cannot see stage groups, so it may warn
there unnecessarily — it never misses a case.

`fideRelevant`: FIDE prescribes the rating-based initial order only for the
Swiss systems. RR lots and KO seeding are regulation matters; WAM is not a
FIDE system.

KO verification (`knockout/seeding.ts`, `round-generation/knockout-*.ts`):
`BY_RATING` re-sorts by rating / team average, `RANDOM` shuffles, `MANUAL` uses
the arbiter's seeds (`startingRank`, set via `PATCH /players/seeding`; team KO
now loads teams `orderBy startingRank`). Skipping the order check is safe for
every method and required for `MANUAL`. Exact rating ties under `BY_RATING`
are broken by FIDE title, then name (individual) and by team name with
`localeCompare` (team, like `sortTeams` `rating_avg`) — no longer by
registration order. `wamKoSeedingMethod` is not read by any generator today.

The 409 `PARTICIPANTS_NOT_SORTED` payload gains `criterion`
(`tournament.sortingDisplay`), `fideRatingType` (for the label),
`fideRelevant` and `fideModeActive`.

### B. FIDE title in the sort key

`src/lib/player-sorting.ts`: `getSortKey` is rating (per criterion) → FIDE title
rank → (secondary rating for the THEN modes) → name. `fideTitleRank` /
`FIDE_TITLE_ORDER` are new (no title-order helper existed). The preflight
selects `title`. One exported `DEFAULT_SORTING_DISPLAY = "NAT_THEN_INT_RATING"`
is the fallback for unknown values in `getSortKey`, `getPlayerRating`
(`src/lib/pairing/converter.ts`) and the `PlayerTable` prop default. Every
valid enum value keeps its explicit branch, so only unknown values change.
Team order is unchanged (team averages have no title).

### C. Dialog explains and offers

`src/components/pairing/sort-warning-dialog.tsx` (shared by `pairings-view.tsx`,
`team-pairings-view.tsx`, `knockout-view.tsx`):

- "Checked against: <criterion label> (tournament setting “Sorting/Display”)"
  — for everyone.
- A "Sort by" select with all seven rating criteria, preselected with the
  tournament's own; shown only with an auto-fixable violation AND config
  access (OWNER / FULL — `canChangeSortCriterion` from
  `getTournamentAccess().canAccessConfig`). OPERATIONS collaborators can still
  sort by the current criterion.
- "Sort now and continue" runs the shared `sortAndContinue`
  (`src/components/pairing/sort-and-continue.ts`): sort (sending a changed
  criterion), then retry generation **without** `force`, so anything still
  failing — including board order newly failing under the new criterion —
  re-opens the dialog. Only "Continue anyway" sends `force`.
- Above the buttons: when `fideRelevant` and the starting order itself is
  violated, a destructive "Not FIDE-conform (FIDE rules for Swiss tournaments)"
  notice; otherwise a neutral note. With FIDE mode active "Continue anyway" is
  disabled and the text says to sort (FIDE mode cannot be switched off:
  ACTIVE→NONE is refused, revocation exists only as break-glass on other
  blocked actions).

### D. One field stays the truth

`players/resort` and `teams/sort` accept an optional `sortingDisplay`
(`sortingDisplaySchema`), only with a rating sort (`RATING` / `rating_avg`).
A value equal to the current one is no change (allowed any time). A different
value:

- needs config permission (`requireConfigPermission`, 403 `requiresFullAccess`
  for OPERATIONS — same as the settings PUT);
- is only allowed before round 1 (409 `SORT_CRITERION_PRE_R1_ONLY`);
- is persisted on the tournament in the same transaction as the rank rewrite,
  with a `TOURNAMENT_SETTINGS_UPDATED` audit entry.

Reason: the Swiss engine takes its ratings from `sortingDisplay`, so sorting by
Y while the tournament says X would hand the engine an inconsistent list. Both
routes Zod-validate their bodies and answer `{ error, details: flatten() }`.

### E. Flag non-conformity

`prelude.ts`: the check also runs with `force` (no-op past round 1). When it
still reports a violation:

- `fideMode === "ACTIVE"`, `fideRelevant`, and the player/team order is
  violated → 409 `FIDE_MODE_LOCKED` (`tournamentApi.fideModeUnsortedStartBlocked`),
  no break-glass. A board-order-only finding is not blocked.
- otherwise the round is generated and the override is attached to the
  **single** round-1 `ROUND_GENERATED` entry as `meta.startingOrderOverride =
  { criterion, fideRatingType, fideRelevant, violations }`
  (`auditRoundGenerated(..., ctx.startingOrderOverride)`). Every generator
  of a tournament type's round 1 does so (knockout too, since `e10c6a17`).
  Only a placement bracket or playoff round robin stage that creates round 1
  (every round of the qualifying stage deleted after its transition) writes
  its entry without it; the route writes one fallback row then
  (`auditStartingOrderOverride`) — never two rows. No dedicated
  `AuditEventType` (would need a migration).
- `redactForPublic` strips `ROUND_GENERATED.meta.startingOrderOverride`, so
  `GET /api/public/tournaments/<slug>/audit` never exposes it (the public
  activity page renders only type + date anyway).
- The arbiter's Activity tab renders it in words
  (`AuditStartingOrderNote`): "Starting order did not follow <criterion> — not
  FIDE-conform (continued anyway)", or the board-order variant with team names.
- The unrated lottery is exempt (deliberate shuffle, own audit entry).

FIDE mode also locks other non-conform changes of pairing numbers
(`players/resort`): `RANDOM` at any time and any re-rank after round 1 →
409 `FIDE_MODE_LOCKED` (`fideModeActionBlocked`), break-glass `breakGlass: true`
revokes FIDE mode in the same transaction (action `STARTING_RANK_CHANGE`); the
players page uses the standard `FideModeBreakGlassDialog`. A pre-R1 rating
resort stays open. `players/seeding` needs no guard: it is KNOCKOUT-only and
FIDE mode can only be ACTIVE on SWISS.

Players / teams pages (pre-R1, where the order is checked, not for read-only
viewers): a neutral `StartingOrderNotice` — "does not yet follow <criterion> —
re-sort before round 1" — with the re-sort action inline. The hard
"not FIDE-conform" wording is reserved for the dialog and the audit record.
The resort / sort help texts name the criterion.

### F. Texts

Rewritten `pairing.participantsNotSortedDescription`, `playersNotSorted`,
`teamOrderNotSorted`, `sortByHint` (names what a criterion change affects:
displayed ratings, rating categories, rating-based tiebreaks),
`arbiterHelp.players.resortStartingRank`, `arbiterHelp.teams.sort`; new keys
for the criterion line, select, FIDE notice, neutral note, FIDE-mode block, the
notices, the audit note and the API errors. The `sortingDisplay.*` labels and
`tournament.sortingDisplay` were cleaned of machine-translation debris in all
29 non-source locales (guard: `src/i18n/__tests__/sorting-display-label-quality.test.ts`).
Authored in `de` + `en`, propagated to all 31 locales.

### G. Docs / MCP

`docs/plans/pre-r1-sorting-warning.md` updated; MCP `force` description,
`resort_players` (sortingDisplay, breakGlass) / `sort_teams` inputs and the REST
catalogue entry for `/players/resort` (`body: resortBodySchema`).

## Tests

- `src/lib/__tests__/player-sorting.test.ts`: title tiebreak, default fallback.
- `src/lib/pairing/__tests__/sort-check-scope.test.ts`: the table above, every
  `rrMode` × `rrSortOrder`.
- `src/lib/pairing/__tests__/preflight-sort-check.test.ts`: all seven types.
- `src/lib/knockout/__tests__/seeding-tiebreak.test.ts`: KO tie-breaks.
- `src/app/api/tournaments/[id]/rounds/__tests__/generation-guards.test.ts`,
  `team-generation.test.ts`, `knockout-generation.test.ts`: 409 payload,
  force + one audit row per type, FIDE-mode block and board-order exemption,
  KO tie-break and team-KO `startingRank` order.
- `src/app/api/tournaments/[id]/players/__tests__/resort-behavior.test.ts`,
  `teams/__tests__/sort-criterion.test.ts`: criterion override, config
  permission, same-criterion no-op, FIDE lock + break-glass, error shape.
- `src/lib/audit/__tests__/redact-starting-order.test.ts`,
  `src/app/api/public/tournaments/[slugOrId]/audit/__tests__/`: public redaction.
- `src/components/pairing/__tests__/sort-warning-dialog.test.tsx`,
  `sort-and-continue*.test.ts`, `src/components/tournament/__tests__/`
  (notice, audit note, break-glass wiring).
- `src/i18n/__tests__/sorting-display-label-quality.test.ts`,
  `pre-r1-sort-copy.test.ts`.
- `e2e/tests/api/arbiter-round/resort-and-seeding.spec.ts`.

## Known gaps / open decisions

- **unratedHandling vs. the check** (left for a separate decision): the check
  and the resort sort unrated players as rating 0, while under
  `BLANKET_DEFAULT` the engine and tiebreaks see `unratedDefaultRating`.
  Example, default 1500: A 1600, C 1400, B unrated. The check accepts A, C, B
  (B = 0 last), although by the ratings the engine uses (B = 1500) the order
  should be A, B, C; the arbiter's manual A, B, C is flagged as unsorted.
- Some locales' first-round strings quote the "Sorting/Display" field name in
  older wording than the cleaned `tournament.sortingDisplay` label.
- Pre-existing strings outside this feature still cite "C.04"
  (`unratedHandlingHelp`, `resortDangerBody`).
