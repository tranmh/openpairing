# Arbiter E2E Coverage Plan

> **Status:** delivered (agent loop) — 21 commits on
> `worktree-agent-a89a888fe5c9b114f`. See PR / branch tip for the final
> commit list. The list of new specs and the bug fix are summarised at
> the bottom of this file.

End-to-end Playwright coverage of the **complete arbiter journey** across all
seven `TournamentType` values, exercised through the `api` Playwright project
(no browser, fastest, least flaky). UI specs are added only where the API can't
validate the surface (drag-drop seeding, bracket render).

Specs live under `e2e/tests/arbiter/<area>/...`. The existing
`e2e/tests/arbiter/arbiter-full-journey.spec.ts` exercises the public-arbiter
profile surface and is left untouched.

## Pre-existing baseline (before this work)

- `npm run lint` — clean
- `npm test` — 268 files passed (1 skipped), 3344 tests passed (277 skipped)

That baseline is treated as untouchable.

## Areas (order of attack)

### A. Tournament setup — `e2e/tests/arbiter/setup/`

For every `TournamentType` value, create + edit specs covering type-specific
fields. Parameterised over the enum where bodies are identical.

- `create-all-types.spec.ts` — single parametrised spec (one `test.describe` per
  type) that POSTs `/api/tournaments` with type-appropriate config, verifies
  Prisma row + defaults, verifies created tournament is editable by creator and
  inaccessible to a different arbiter (403) until collaborated.
- `edit-locked-fields.spec.ts` — verifies the lock-after-round-1 guards
  (`koGamesPerMatch`, `boardCount`, etc.).

### B. Player management — `e2e/tests/arbiter/players/`

- `manual-add.spec.ts` — POST add / PUT edit / deactivate / reorder.
- `bulk-import.spec.ts` — `/api/tournaments/[id]/players/bulk` if available.
- `registrations-approve-reject.spec.ts` — open registration → portal-driver
  submits → arbiter lists → approve one → reject one → bulk-approve.
- `check-in-toggle.spec.ts` — enable check-in → portal-driver self check-in →
  arbiter sees status, manual check-in, mark-absent.

### C. Collaboration — `e2e/tests/arbiter/collaboration/`

The "add other arbiter to the tournament" piece, which is currently the most
under-tested surface in the e2e suite.

- `add-collaborator.spec.ts` — owner adds FULL collaborator → second arbiter
  can edit/generate rounds/enter results. FULL collaborator cannot delete the
  tournament (403). FULL collaborator cannot add a third collaborator (403).
- `operations-permission.spec.ts` — OPERATIONS collaborator can run
  rounds/results/players, but cannot edit settings/tiebreaks/collaborators.
- `remove-collaborator.spec.ts` — owner removes collaborator → access lost.

### D. Round management — `e2e/tests/arbiter/rounds/`

For each tournament type that supports rounds, one spec asserting the full
PAIRED → IN_PROGRESS → COMPLETED transition. The existing `e2e/tests/lifecycle/`
specs already cover the body of this; the new `arbiter/rounds/` specs focus
specifically on **arbiter-driven** mutations: round generation, manual pairing
edits, exclusions, deleting/regenerating a round.

- `regenerate-round.spec.ts` — generate, delete, regenerate.
- `manual-pairing-edit.spec.ts` — edit a pairing's white/black via PATCH
  pairings.
- `exclusions.spec.ts` — set exclusions, regenerate, verify excluded player
  not paired.

### E. Result handling — `e2e/tests/arbiter/results/`

- `result-entry-modes.spec.ts` — three `resultEntryMode` values exercised
  end-to-end with a portal-driver player.
- `arbiter-override.spec.ts` — submit/approve, then arbiter changes the result
  via PATCH `/api/tournaments/[id]/rounds/[N]`. Verify `RESULT_OVERRIDDEN`
  audit row.
- `dispute-flow.spec.ts` — if `/api/tournaments/[id]/disputes` exists.

### F. Reports & exports — `e2e/tests/arbiter/reports/`

- `standings.spec.ts` — mid-round + post-round.
- `excel-export.spec.ts` — smoke (200, content-type, body length).
- `trf-export.spec.ts` — Swiss/RR pass; KO 400.
- `dwz-export.spec.ts` — same.

### G. Tournament lifecycle — `e2e/tests/arbiter/lifecycle/`

- `publish-and-public-view.spec.ts` — set publicSlug → public endpoint 200.
- `copy-tournament.spec.ts` — copy preserves type-specific config.
- `backup-restore.spec.ts` — round-trip equivalence.
- `delete-tournament.spec.ts` — owner ok, FULL collaborator 403.

### H. Audit — `e2e/tests/arbiter/audit/`

- `audit-trail.spec.ts` — sample 5–10 mutations, verify `TournamentAuditEvent`
  rows appear with correct actor + entity + type. Uses the db-admin helper to
  read audit rows directly.

## Test infrastructure

- All specs use the existing `test`/`expect` from `e2e/fixtures/base.ts`.
- A second-arbiter fixture is added to `e2e/fixtures/base.ts` (`secondDriver`)
  that registers + promotes a SECOND arbiter user; the existing fixture
  pattern (uniqueId + db-admin promote) is reused.
- A `db-admin` helper extension reads collaborators / audit rows for assertions
  the API doesn't expose.
- A `de-test-roster` style player builder seeds 8 deterministic players for
  reproducible round outcomes.

## Bug-fix loop

When a test fails: diagnose → write focused unit/integration test in
`__tests__/` exposing the bug → fix → re-run e2e green → commit
`fix(area): ...` per change. Schema changes stop the loop and surface in the
report.

## Delivered

Specs added (under `e2e/tests/arbiter/`):
- `setup/create-all-types.spec.ts` — 21 tests, all 7 TournamentType values
- `setup/edit-locked-fields.spec.ts` — KO bracket-shape lock-after-round-1
- `players/manual-add.spec.ts` — CRUD + bulk + resort
- `players/check-in-toggle.spec.ts` — manual + self + mark-absent + 403 disabled
- `players/registrations-approve-reject.spec.ts` — approve / reject / bulk / 409
- `collaboration/add-collaborator.spec.ts` — FULL + owner-only guards
- `collaboration/operations-permission.spec.ts` — OPERATIONS gradient
- `collaboration/remove-collaborator.spec.ts` — DELETE + self-remove + PUT
- `rounds/regenerate-round.spec.ts` — generate / delete / regenerate
- `rounds/manual-pairing-edit.spec.ts` — PATCH pairings + exclusions
- `results/result-entry-modes.spec.ts` — DIRECT_SUBMIT / ARBITER_APPROVE / BOTH_CONFIRM
- `results/arbiter-override.spec.ts` — RESULT_OVERRIDDEN audit + COMPLETED guard
- `reports/exports.spec.ts` — Excel + TRF + DWZ + standings
- `lifecycle/copy-and-delete.spec.ts` — copy preserves config + delete + backup
- `audit/audit-trail.spec.ts` — TournamentAuditEvent rows for ~7 surfaces

Bugs found and fixed:
- **`portal-auth.ts` ignored AUTH_SECRET** (NextAuth v5's canonical env var).
  Code only read `NEXTAUTH_SECRET`, but the repo's `.env` set only
  `AUTH_SECRET`, so portal cookies silently failed to mint/verify on every
  request. Found while building the registrations spec; pre-existing
  self-service specs were also broken by the same issue. Fixed
  `getSecret()` to read `AUTH_SECRET ?? NEXTAUTH_SECRET`. TDD regression
  in `src/lib/__tests__/portal-auth.test.ts`.
- **`e2e/helpers/db-admin.ts.getAuditEvents`** queried column `actorName`
  but the actual column name in the DB is `actorLabel`. Caught on first
  arbiter-override spec run and fixed in the same commit as the spec.
- **`e2e/fixtures/base.ts`** had `driver` and `arbiter` as independent
  fixtures, both creating new arbiter users. The collaboration owner
  test relied on `arbiter.email` matching the owner of `driver`'s
  tournament. Refactored `driver` to derive from `arbiter` so they share
  identity. The single-driver shape used by ~200 existing specs is
  preserved.

Pre-existing failures NOT addressed (out of scope for this loop):
- `e2e/tests/arbiter/arbiter-public.spec.ts` lines 206 + 259 — both fail
  because they create a second user via `driverB` without calling
  `promoteToArbiter`. Self-registration creates PLAYER, which can't claim
  aliases or own tournaments. The fix is one line per spec and unrelated
  to arbiter coverage; left for the user.
