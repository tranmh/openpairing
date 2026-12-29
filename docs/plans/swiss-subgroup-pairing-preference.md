# Swiss subgroup pairing preference (individual Swiss)

> **Status: IMPLEMENTED** (2026-09-01) — deviations from the original plan are
> marked inline below; scope cuts are listed under *Out of scope / follow-ups*
> and mirrored in `docs/qa/swiss-subgroups.md`.

Arbiters can define **subgroups** within an individual Swiss tournament and assign each
player to **0 or 1** subgroup. When players are tied on points, the pairing should
**prefer** opponents from the same subgroup — as a *soft* preference, never at the cost
of a legal pairing.

Decisions taken with the user (2026-09-01):

| Question | Decision |
| --- | --- |
| Enforcement strength | **Soft preference only** — post-engine improvement pass; cross-subgroup pairs stay possible whenever they are the only tied option |
| Round scope | **From round 1** — early rounds pair mostly intra-subgroup while everyone is tied |
| JaVaFo | **bbpPairings-only** — UI hides/disables subgroup settings when JaVaFo is the engine, with an explanatory hint |
| Management UX | **Settings section + per-player field** — subgroup CRUD in tournament settings, assignment dropdown in the player table with bulk assign |

## Why neither engine can do this natively

- **bbpPairings v6** and **JaVaFo 2.2** both implement FIDE C.04 Dutch rules exactly.
  Neither exposes any *soft* preference input: TRF(x) has no "prefer X vs Y" code, and
  neither engine has a CLI/config option for weighted opponent selection.
- The only constraint lever is the **hard prohibition** (TRF code `260`), which this
  codebase already emits for forbidden pairs and Vereinsschutz
  (`src/lib/pairing/trf-writer.ts`, `applyControls`). That expresses "never pair",
  not "prefer" — inverting the preference into prohibitions would forbid cross-subgroup
  games outright and distort the Swiss system (rejected: user chose soft preference).
- **JaVaFo ignores `260` lines entirely** (it has no forbidden-pairs feature), which is
  also why the existing forbidden-pairs/Vereinsschutz controls are effectively
  bbp-specific. Consistent with that, this feature is offered for bbpPairings only.

Therefore the preference is implemented **around** the engine: run bbpPairings
unchanged, then run a deterministic improvement pass over its output.

Note: the pass itself is engine-agnostic (it only reads engine *output*), so enabling
it for JaVaFo later is a one-line gating change — the bbp-only restriction is a product
decision, not a technical one.

## Algorithm — post-engine subgroup swap pass

New pure module `src/lib/pairing/subgroup-preference.ts`, applied in
`round-generation/swiss.ts` **after** `engine.generatePairings()` and **before**
`orderPairingsForDisplay()`.

Inputs: the round's pairings, per-player `{ cumulativeScore, subgroupId | null,
playedOpponentIds, colorHistory }`, and the round's controls (forbidden pairs, club
groups with released players).

1. **Swap classes.** Partition the round's non-bye pairings into classes where **all
   four players of any two candidate pairings have identical cumulative score**. This
   matches the user's spec ("same points after n rounds") and — critically — leaves the
   engine's downfloat/upfloat structure untouched: any pairing containing players of
   unequal score is never modified.
2. **2-opt improvement.** Within each class, repeatedly consider pairs of pairings
   (A vs B) in stable board order and re-match their players when the re-matching:
   - strictly increases the number of same-subgroup pairs in the class,
   - creates no rematch (checked against full game history),
   - violates no forbidden pair and no active club-group (Vereinsschutz) prohibition,
   - admits a legal color assignment for both new pairs (C.04 absolute color limits:
     no three same colors in a row, no ±2 color imbalance beyond the allowed cases).
   Iterate to a fixed point with a bounded iteration count. Deterministic order in →
   deterministic pairings out (regenerating a round reproduces the same result).
3. **Color assignment** for changed pairs follows due-color rules (stronger color
   preference decides; alternation as tiebreak), reusing the conventions in
   `color-swap.ts`. If neither orientation is legal, the swap is rejected.
4. ~~Players without a subgroup (`subgroupId = null`) participate in swaps only as
   passive partners — a swap counts as an improvement solely by the same-subgroup pair
   count, so unassigned players never block or force anything.~~
   **Superseded by the amendment of 2026-11-10 below.**

### Amendment 2026-11-10 — players without a subgroup are paired first

Arbiter feedback (`vm-altbach-2627`): with unassigned players as passive wildcards they
ended up facing whichever grouped players were left over. Requested: within a score
group, pair the players **without** a subgroup against each other first, then the
subgroup members.

Decisions taken with the user:

| Question | Decision |
| --- | --- |
| Who gets the bye | **Unchanged** — bbpPairings' normal FIDE choice; the pass still never touches byes or floats |
| Algorithm | **Priority order inside the existing pass** (no separate engine pools) |

Implementation: the 2-opt objective is now lexicographic — (1) number of pairs of two
unassigned players, then (2) number of same-subgroup pairs. A swap is accepted only
when it strictly improves that tuple; all hard checks (rematch, forbidden pairs, club
protection, C.04 color legality, tied-only swap classes) are unchanged. A swap that
forms an unassigned-vs-unassigned pair can never break a same-subgroup pair (both
unassigned players came from mixed pairs), so neither count ever drops below the engine
output. The no-op gate (fewer than two assigned players) is unchanged, so tournaments
without subgroups keep the plain engine output.

Upgrade path (not v1): replace 2-opt with optimal maximum-weight matching per class
(exhaustive for small classes). The module boundary is designed so only step 2 changes.

**Gating** (all must hold, otherwise the pass is a no-op):
- `tournament.type === "SWISS"` (individual),
- effective engine (`stageSwissOverrides.pairingEngine ?? tournament.pairingEngine`)
  is `BBP_PAIRINGS`,
- the tournament has at least one subgroup with ≥ 2 active assigned players.

The pass only **re-matches within the engine's own output** — it never changes who
plays this round, who gets the bye, or the score profile of any pairing, so preflight
validation, bye handling, and board ordering (`orderPairingsForDisplay`) stay as-is.

## Data model

New model + nullable FK (not reusing `Player.group`, which is WAM's group name and is
written by importers with different semantics):

```prisma
model Subgroup {
  id           String     @id @default(cuid())
  tournamentId String
  name         String
  tournament   Tournament @relation(fields: [tournamentId], references: [id], onDelete: Cascade)
  players      Player[]
  createdAt    DateTime   @default(now())

  @@unique([tournamentId, name])
}

// Player
subgroupId String?
subgroup   Subgroup? @relation(fields: [subgroupId], references: [id], onDelete: SetNull)
```

**Migration impact**: purely additive — new table + nullable `Player.subgroupId`
column with FK. No existing rows are rewritten; the `ALTER TABLE` is metadata-only, so
the ACCESS EXCLUSIVE lock is momentary. Deleting a subgroup nulls assignments
(`SetNull`); deleting a tournament cascades. Rollback: drop the column, drop the table
— no data outside the feature is touched.

## API

Mirror the existing `forbidden-pairs` route family:

- `GET /api/tournaments/[id]/subgroups` — list (read access:
  `requireTournamentReadAccess`)
- `POST /api/tournaments/[id]/subgroups` — create (mutation:
  `requireTournamentAccess`)
- `PATCH /api/tournaments/[id]/subgroups/[subgroupId]` — rename
- `DELETE /api/tournaments/[id]/subgroups/[subgroupId]` — delete (assignments nulled)
- `PUT /api/tournaments/[id]/subgroups/[subgroupId]/players` — bulk assign/unassign
  player IDs (validated: players must belong to the tournament)
- Extend the player update schema (`src/lib/validations/player.ts`) with optional
  `subgroupId` (nullable; must reference a subgroup of the same tournament).

Zod schema in `src/lib/validations/subgroup.ts` (name: trimmed, 1–50 chars, unique per
tournament → 409-style error with i18n message). Error shape `{ error, details }` per
API conventions; follow the `add-api-route` skill for tests + i18n keys.

## UI (as implemented)

- **Manager dialog** `subgroup-manager.tsx` (pattern: `forbidden-pairs-dialog.tsx`),
  opened from a "Subgroups" toolbar button on the **players page** — create /
  rename / delete subgroups and edit member sets (checkbox list = the bulk
  assignment mechanism). Rendered only for individual Swiss. Warning banners when
  the engine is JaVaFo and when FIDE mode is ACTIVE. *(Deviation: lives on the
  players page next to the player data rather than inside the settings form —
  matches the forbidden-pairs precedent and keeps assignment player-centric.)*
- **Player table**: subgroup column with inline per-player select
  (auto-shown once the first subgroup exists; plain text for read-only viewers).
- **Pairings view badge**: DEFERRED — requires threading subgroup data through the
  pairing-view data chain; see follow-ups.
- **Help page**: DEFERRED — every `content.<locale>.ts` (31 files) must change in
  structural lockstep (parity test); in-context tooltips (`arbiterHelp.players.*`)
  and the dialog description carry the explanation instead.
- Public/kiosk views: unchanged in v1 (subgroups are an arbiter-facing concept).
- QA checklist: `docs/qa/swiss-subgroups.md`.

## i18n

New keys authored in `messages/de.json` + `messages/en.json`, propagated to all 31
locale bundles (parity test enforces this). Areas: settings section, player column,
pairing badge/tooltip, API error messages, help content.

## Tests

- `src/lib/pairing/__tests__/subgroup-preference.test.ts` (primary, pure-function):
  - player set / bye rows / cross-score pairings preserved bit-for-bit,
  - same-subgroup pair count never decreases; known fixtures reach the optimum,
  - no rematches; forbidden pairs and club groups respected,
  - color legality after swaps; deterministic across runs,
  - null-subgroup players never treated as a group of their own,
  - no-op when gating conditions fail (JaVaFo, no subgroups, < 2 members).
- Round-generation wiring test: engine output → pass applied only for SWISS +
  bbpPairings (mock engine).
- API route tests: CRUD, cross-tournament subgroupId rejection, bulk assign.
- i18n parity covered by the existing translations test.

## Tournament-type coverage (justified exclusions)

- **SWISS** — in scope (this feature).
- **SWISS_TEAM** — excluded per explicit user scope ("swisschess single"); team Swiss
  pairs by TPN under C.04.6 — a team-level subgroup preference is a possible follow-up.
- **ROUND_ROBIN / RR_TEAM** — everyone plays everyone; a pairing preference is
  meaningless.
- **WAM** — already has its own group system (group round-robins); orthogonal. The
  subgroup UI is not shown for WAM to avoid confusion with WAM groups.
- **KNOCKOUT / KNOCKOUT_TEAM** — bracket-determined pairings; no score groups exist.

Type conversion (`convert-type-button.tsx`): converting away from SWISS keeps subgroup
rows in the DB but hides the UI and disables the pass (gating handles this); converting
back restores them.

## FIDE mode (as implemented)

The pass modifies engine output outside C.04, so it is skipped entirely at
**generation time** while `fideMode === "ACTIVE"` (round-generation gate in
`swiss.ts`). This is enforced at the single point that matters and also covers
subgroups configured *before* the mode was enabled — no config-time break-glass
needed; the manager dialog shows a warning instead. Audit events
`SUBGROUP_CREATED/UPDATED/DELETED` cover config changes.

## Out of scope / follow-ups

- JaVaFo enablement (trivial gating change if ever wanted).
- SWISS_TEAM variant.
- Optimal matching instead of 2-opt.
- Same-subgroup badge on the pairings view.
- Help-page entries (all 31 `content.*.ts` in lockstep).
- Subgroup column in Excel player-list export; public display of subgroups.
- Deriving subgroups automatically from club/category (user chose manual management).

## Implementation order

1. Prisma migration + generated client (`Subgroup`, `Player.subgroupId`).
2. `subgroup-preference.ts` + unit tests (pure logic first).
3. Wire into `round-generation/swiss.ts` behind gating + wiring test.
4. Validation schema + API routes + route tests.
5. Settings UI + player-table assignment + pairing badge.
6. i18n keys (de/en + 29 propagated), help content, QA checklist.
