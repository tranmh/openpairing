# QA checklist — Swiss subgroups (pairing preference for point-tied players)

Change under test (docs/plans/swiss-subgroup-pairing-preference.md):

- New `Subgroup` entity + `Player.subgroupId`; CRUD API under
  `/api/tournaments/[id]/subgroups`, bulk member PUT, per-player PATCH.
- Soft post-engine pass in Swiss round generation: point-tied players are
  re-matched to prefer same-subgroup opponents (individual Swiss +
  bbpPairings only; skipped for JaVaFo and while FIDE mode is ACTIVE).
- Players page: "Subgroups" toolbar button (SWISS only) opening the manager
  dialog (create / rename / delete / edit members), plus an inline subgroup
  column with per-player assignment.

Automated coverage: pass unit tests
(`src/lib/pairing/__tests__/subgroup-preference.test.ts`, 19 tests —
invariants: player set preserved, no rematches, forbidden pairs + club
protection respected, C.04 color legality, determinism, cross-score
pairings untouched), column-key tests (`player-table-columns.test.ts`),
i18n parity vitest (all 31 bundles), and
`e2e/tests/api/subgroups/subgroups.spec.ts` (13 passing on 2026-09-01:
CRUD + auth matrix 401/403/400/404/409, member assignment semantics, and
live-engine behavior — bbpPairings round 1 re-matched fully intra-subgroup,
JaVaFo unchanged).

## Matrix (role × page × viewport × locale)

Functional behavior is covered by the API e2e spec (dev-container run,
2026-09-01). Visual cells below are left open for a browser QA pass —
the container used for implementation has no display baseline for this
feature yet.

### ARBITER (owner) — `/tournaments/[id]/players`

- [ ] SWISS tournament: "Subgroups" toolbar button visible; dialog opens; create/rename/delete works; member checkboxes save — DE + EN, 375/768/1280
- [ ] Subgroup column appears once the first subgroup exists; inline select assigns/unassigns; toast on API error
- [ ] Non-SWISS tournament (RR/team/KO/WAM): no subgroups button, no column
- [ ] JaVaFo tournament: dialog shows the "requires bbpPairings" warning
- [ ] FIDE-mode ACTIVE tournament: dialog shows the "not applied" warning
- [ ] RTL (`ar`) + CJK (`zh`) spot-check of dialog layout

### ARBITER (foreign, read-only)

- [ ] No subgroups button; subgroup column (if groups exist) renders names as text, no selects (defense in depth: APIs 403 — automated)

### Pairings

- [x] Round 1 with two 4-player subgroups mirroring the rating halves: all four boards intra-subgroup (automated, real bbpPairings)
- [x] JaVaFo: pairings identical to pure Dutch (automated)
- [x] Unassigned players unaffected; full player set preserved (automated)
- [x] Tied players without a subgroup are paired against each other first, ahead of same-subgroup pairs; byes/floats unchanged (automated, unit tests — amendment 2026-11-10)

## Heuristic sweep

- [x] Empty state: "No subgroups yet." in dialog
- [x] `aria-label`s on icon-only buttons (members/rename/delete/close)
- [x] Error copy via i18n (`subgroups.saveFailed`, API keys in `tournamentApi`)
- [ ] Keyboard navigation through dialog controls (browser pass)
- [ ] axe run on players page with dialog open (browser pass)

## Known scope cuts (follow-ups)

- Same-subgroup badge on the pairings view (needs subgroup data in the
  pairing-view chain) — documented in the plan.
- Help-page entry (all 31 `content.*.ts` files must change in lockstep due
  to the structural parity test) — in-context tooltips cover the feature.
