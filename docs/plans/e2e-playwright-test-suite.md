# E2E Playwright Test Suite Plan

## Context

OpenPairing2 is approaching go-live. We need comprehensive E2E tests covering full tournament lifecycles across all modes and sizes, including WAM mode, self-service registration, check-in, and player result entry. Tests run via REST API with a strategy pattern abstraction so UI tests can be added later without rewriting test logic.

## Tech Decisions

- **Playwright** for test runner (supports both API and browser tests in one framework)
- **Strategy pattern**: `TournamentDriver` interface with `ApiDriver` implementation now, `UiDriver` later
- **Separate `PortalDriver`** interface for player-facing self-service operations (magic link, registration, check-in, result submission)
- **Test isolation**: Each test creates a unique user + tournament, enabling full parallelism
- **No shared state**: Tests don't depend on each other or on seed data
- **Portal auth workaround**: Since magic links require email delivery, the `ApiPortalDriver` sets the portal cookie directly (matching the format `__portal_{tournamentId}` = `{email, expires}`) to bypass email sending

## Directory Structure

```
e2e/
  run.sh                           # Convenience runner with precondition checks
  playwright.config.ts
  global-setup.ts                  # Verify DB connectivity, run migrations if CI

  drivers/
    tournament-driver.ts           # Strategy interface for arbiter/admin operations
    portal-driver.ts               # Strategy interface for player self-service operations
    api-driver.ts                  # REST API implementation of TournamentDriver
    api-portal-driver.ts           # REST API implementation of PortalDriver
    driver-factory.ts              # Returns active drivers based on env/config

  fixtures/
    base.ts                        # Playwright fixtures: driver, portalDriver, testUser

  data/
    player-builder.ts              # Fluent builder for player objects
    team-builder.ts                # Fluent builder for team objects
    tournament-builder.ts          # Fluent builder for tournament configs
    result-generators.ts           # Deterministic result generators

  helpers/
    assertions.ts                  # Domain-specific expect helpers
    tournament-runner.ts           # Orchestrates: add players → pair → results → repeat

  tests/
    lifecycle/
      swiss-individual.spec.ts     # 8-player, 5 rounds, full lifecycle
      swiss-baku.spec.ts           # Swiss with Baku acceleration
      round-robin-standard.spec.ts # 6-player RR
      round-robin-scheveningen.spec.ts
      round-robin-simultaneous.spec.ts
      round-robin-manual.spec.ts
      swiss-team.spec.ts           # 4 teams × 4 boards
      rr-team.spec.ts              # 3 teams × 2 boards
      wam.spec.ts                  # WAM group-based RR (mixed group sizes)

    self-service/
      registration-flow.spec.ts    # Full: publish → register → approve/reject → bulk approve
      check-in-flow.spec.ts        # Manual check-in, QR scan, mark-absent, self check-in
      result-direct-submit.spec.ts # DIRECT_SUBMIT: player submits → result applied immediately
      result-both-confirm.spec.ts  # BOTH_CONFIRM: submit → opponent confirm/dispute → arbiter override
      result-arbiter-approve.spec.ts # ARBITER_APPROVE: submit → arbiter approve/override

    config/
      tiebreaks.spec.ts            # Change tiebreaks, verify standings order
      categories.spec.ts           # AGE/RATING categories
      forbidden-pairs.spec.ts      # Verify pairing constraint
      prizes.spec.ts               # CRUD prizes

    scale/
      medium-swiss.spec.ts         # 32 players, 7 rounds
      large-swiss.spec.ts          # 64 players, 9 rounds (timeout: 120s)

    operations/
      backup-restore.spec.ts       # Export → import → verify identical
      copy-tournament.spec.ts      # Copy → verify setup matches
      publish.spec.ts              # Publish/unpublish tournament
      delete-round.spec.ts         # Delete last round, re-pair

    export/
      trf-export.spec.ts           # Validate TRF format
      dwz-export.spec.ts           # Validate DWZ XML
      excel-export.spec.ts         # Verify Excel download

    auth/
      permissions.spec.ts          # Wrong user gets 403, unauthenticated gets 401
```

## Strategy Pattern Interfaces

### TournamentDriver (Arbiter/Admin operations)

**File: `e2e/drivers/tournament-driver.ts`**

```typescript
export interface TournamentDriver {
  // Auth
  registerUser(name: string, email: string, password: string): Promise<void>
  login(email: string, password: string): Promise<void>

  // Tournament CRUD
  createTournament(config: Record<string, unknown>): Promise<TournamentData>
  getTournament(id: string): Promise<TournamentData>
  updateTournament(id: string, updates: Record<string, unknown>): Promise<TournamentData>
  deleteTournament(id: string): Promise<void>

  // Players
  addPlayer(tid: string, player: Record<string, unknown>): Promise<PlayerData>
  addPlayersBulk(tid: string, players: Record<string, unknown>[]): Promise<{ imported: number }>
  getPlayers(tid: string): Promise<PlayerData[]>
  updatePlayer(tid: string, pid: string, updates: Record<string, unknown>): Promise<PlayerData>
  deletePlayer(tid: string, pid: string): Promise<void>
  resortPlayers(tid: string): Promise<void>

  // Teams
  createTeam(tid: string, data: { name: string; shortName?: string }): Promise<TeamData>
  getTeams(tid: string): Promise<TeamData[]>
  updateTeam(tid: string, teamId: string, data: Record<string, unknown>): Promise<TeamData>
  deleteTeam(tid: string, teamId: string): Promise<void>
  assignMembers(tid: string, teamId: string, members: MemberAssignment[]): Promise<TeamData>
  sortTeams(tid: string): Promise<void>

  // Rounds & Pairings
  generateRound(tid: string): Promise<RoundData>
  getRound(tid: string, roundNumber: number): Promise<RoundData>
  deleteRound(tid: string, roundNumber: number): Promise<void>
  getPairings(tid: string, roundNumber: number): Promise<PairingData[]>
  editPairings(tid: string, roundNumber: number, edits: PairingEdits): Promise<RoundData>
  setExclusions(tid: string, roundNumber: number, playerIds: string[]): Promise<void>
  submitResults(tid: string, roundNumber: number, results: ResultEntry[]): Promise<RoundData>
  submitBoardResults(tid: string, roundNumber: number, results: BoardResultEntry[]): Promise<RoundData>

  // Config
  setTiebreaks(tid: string, tiebreaks: TiebreakEntry[]): Promise<unknown>
  getTiebreaks(tid: string): Promise<unknown[]>
  setCategories(tid: string, categories: CategoryEntry[]): Promise<unknown>
  getCategories(tid: string): Promise<unknown[]>
  setForbiddenPairs(tid: string, pairs: ForbiddenPairEntry[]): Promise<unknown>
  getForbiddenPairs(tid: string): Promise<unknown[]>
  setPrizes(tid: string, prizes: PrizeEntry[]): Promise<unknown>
  getPrizes(tid: string): Promise<unknown[]>

  // Standings
  getStandings(tid: string, round?: number): Promise<StandingEntry[]>

  // Export
  exportBackup(tid: string): Promise<Record<string, unknown>>
  importBackup(backup: Record<string, unknown>): Promise<{ id: string }>
  exportTrf(tid: string): Promise<string>
  exportDwz(tid: string): Promise<string>

  // Operations
  copyTournament(tid: string): Promise<{ id: string }>
  publishTournament(tid: string, isPublished: boolean): Promise<unknown>
  autoAssignGroups(tid: string): Promise<{ groupA: number; groupB: number }>

  // Registration (arbiter side)
  getRegistrations(tid: string, status?: string): Promise<RegistrationData[]>
  approveRegistration(tid: string, regId: string): Promise<{ status: string; playerId: string }>
  rejectRegistration(tid: string, regId: string, note?: string): Promise<{ status: string }>
  bulkRegistrationAction(tid: string, ids: string[], status: string, note?: string): Promise<{ processed: number }>

  // Check-in (arbiter side)
  getCheckIns(tid: string): Promise<{ players: CheckInPlayer[]; total: number; checkedIn: number }>
  manualCheckIn(tid: string, playerId: string): Promise<unknown>
  scanCheckIn(tid: string, playerId: string, signature?: string): Promise<unknown>
  markAbsent(tid: string): Promise<{ markedInactive: number }>

  // Result submissions (arbiter side)
  getResultSubmissions(tid: string, roundNumber?: number): Promise<ResultSubmissionData[]>
  approveResultSubmission(tid: string, submissionId: string): Promise<unknown>
  overrideResultSubmission(tid: string, submissionId: string, result: string): Promise<unknown>

  // Raw request (for error-case testing)
  rawRequest(method: string, path: string, data?: unknown): Promise<{ status: number; body: unknown }>
}
```

### PortalDriver (Player self-service operations)

**File: `e2e/drivers/portal-driver.ts`**

```typescript
export interface PortalDriver {
  // Auth (simulates magic link cookie)
  authenticateAsPlayer(tournamentSlugOrId: string, email: string): Promise<void>

  // Registration
  submitRegistration(slugOrId: string, data: Record<string, unknown>): Promise<RegistrationData>

  // Portal data
  getPortalData(slugOrId: string): Promise<PortalData>

  // Check-in (player side)
  selfCheckIn(slugOrId: string, playerId: string): Promise<unknown>

  // Result submission (player side)
  submitResult(slugOrId: string, pairingId: string, playerId: string, claimedResult: string): Promise<ResultSubmissionData>
  confirmResult(slugOrId: string, resultSubmissionId: string): Promise<{ status: string }>
  disputeResult(slugOrId: string, resultSubmissionId: string): Promise<{ status: string }>

  // Raw request
  rawRequest(method: string, path: string, data?: unknown): Promise<{ status: number; body: unknown }>
}
```

## API Driver Implementations

### ApiDriver (`e2e/drivers/api-driver.ts`)

Uses Playwright's `APIRequestContext`. Key patterns:
- **Auth**: `GET /api/auth/csrf` → extract csrfToken + cookies → `POST /api/auth/callback/credentials` with form data → capture session cookie
- **All methods**: Include session cookie in headers, return typed JSON
- **File exports**: Return text/buffer for TRF/DWZ/Excel
- **Error handling**: `rawRequest()` returns `{status, body}` without throwing

### ApiPortalDriver (`e2e/drivers/api-portal-driver.ts`)

Simulates the portal player without needing email delivery:
- **`authenticateAsPlayer()`**: Sets cookie `__portal_{tournamentId}` with value `JSON.stringify({email, expires})` — this matches the format set by the verify endpoint in `src/lib/portal-auth.ts`
- **All portal methods**: Include the portal cookie in headers
- Calls public endpoints under `/api/public/tournaments/[slugOrId]/...`

## Driver Factory

**File: `e2e/drivers/driver-factory.ts`**

```typescript
const DRIVER_TYPE = process.env.E2E_DRIVER || 'api';
export function createDriver(context, baseUrl): TournamentDriver { ... }
export function createPortalDriver(context, baseUrl): PortalDriver { ... }
```

## Playwright Fixtures

**File: `e2e/fixtures/base.ts`**

```typescript
export const test = base.extend<{
  driver: TournamentDriver;
  portalDriver: PortalDriver;
}>({
  driver: async ({ request }, use) => {
    const unique = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const driver = createDriver(request, BASE_URL);
    await driver.registerUser(`User ${unique}`, `${unique}@test.local`, 'Test123!');
    await driver.login(`${unique}@test.local`, 'Test123!');
    await use(driver);
  },
  portalDriver: async ({ request }, use) => {
    const portalDriver = createPortalDriver(request, BASE_URL);
    await use(portalDriver);
  },
});
```

## Data Builders

**`e2e/data/player-builder.ts`** — Fluent builder:
- `PlayerBuilder.create(index)` → name, rating spread (2400 - index*25), federation
- `.withClub(name, number)`, `.withBirthDate(date)`, `.withGroup(g)`, `.withRating(nat, intl)`
- `.withEmail(email)` — needed for portal/registration tests
- `.withJokerPoints(points)` — for WAM mode (0, 50, 100, 150)
- `generatePlayers(count, opts?)` — batch with optional club cycling, group split, email generation

**`e2e/data/team-builder.ts`** — Team creation helper:
- `generateTeams(teamCount, playersPerTeam, players)` — creates teams + member assignments

**`e2e/data/tournament-builder.ts`** — Fluent builder with presets:
- `.swiss()`, `.roundRobin(mode)`, `.swissTeam(boards)`, `.rrTeam(boards)`
- `.withRounds(n)`, `.withEngine(e)`
- `.withAcceleration('BAKU')`, `.withClubProtection()`
- `.withRegistration(open, deadline?)` — enables registration
- `.withCheckIn()` — enables check-in
- `.withResultEntryMode(mode)` — ARBITER_APPROVE / BOTH_CONFIRM / DIRECT_SUBMIT
- `.withPublicSlug(slug)` — for portal tests
- `.published()` — sets isPublished

**`e2e/data/result-generators.ts`** — Deterministic result generators:
- `allWhiteWins(pairings)`, `allDraws(pairings)`, `alternatingResults(pairings)`
- `seededRandom(pairings, seed)` — reproducible random results
- `extractBoardResults(teamPairings)` — flattens team pairings to board results

## Tournament Runner Helper

**File: `e2e/helpers/tournament-runner.ts`**

```typescript
async function runTournament(driver, tid, rounds, resultFn) {
  for (let r = 1; r <= rounds; r++) {
    const round = await driver.generateRound(tid);
    const results = resultFn(round.pairings, r);
    await driver.submitResults(tid, round.roundNumber, results);
  }
}

async function runTeamTournament(driver, tid, rounds, resultFn) {
  for (let r = 1; r <= rounds; r++) {
    const round = await driver.generateRound(tid);
    const boardResults = resultFn(round.teamPairings, r);
    await driver.submitBoardResults(tid, round.roundNumber, boardResults);
  }
}
```

## Domain Assertions

**File: `e2e/helpers/assertions.ts`**

```typescript
function expectStandingsOrdered(standings)       // ranks sequential, points descending
function expectAllPlayersPresent(standings, n)    // all n players appear
function expectNoPairingConflict(pairings, pairs) // forbidden pairs not matched
function expectValidTrf(trf, playerCount)         // TRF format validation
function expectValidDwzXml(xml)                   // DWZ XML structure
function expectCrossGroupOnly(pairings, groups)   // Scheveningen: only A vs B
function expectHostPlaysAll(pairings, hostId)     // Simultaneous: host in every game
function expectWithinGroupOnly(pairings, groups)  // WAM: pairings only within groups
```

## Playwright Config

**File: `e2e/playwright.config.ts`**

- `testDir: './tests'`
- `timeout: 60_000` (120s for scale tests via `test.setTimeout()`)
- `workers: 4`
- `webServer`: starts `npm run dev` on `:3000`, reuses existing server locally
- Single `api` project for now; UI project commented out for future

---

## Test Scenarios

### Lifecycle Tests

**`swiss-individual.spec.ts`** — Core happy path:
1. Create SWISS tournament (5 rounds, 8 players)
2. Bulk add 8 players
3. Loop 5 rounds: generate → verify PAIRED status → submit alternating results
4. Get standings → verify 8 entries, ordered by points
5. Export TRF → verify contains all players
6. Export backup → verify structure

**`swiss-baku.spec.ts`** — Acceleration:
1. Create SWISS with `accelerationType: "BAKU"`, 16 players, 5 rounds
2. Run all rounds with seeded random results
3. Verify standings calculated correctly

**`round-robin-standard.spec.ts`**:
1. Create RR with 6 players → generates all 5 rounds at once
2. Submit results per round
3. Verify standings with Sonneborn-Berger

**`round-robin-scheveningen.spec.ts`**:
1. Create RR (mode: scheveningen), 6 players (3 group A, 3 group B)
2. Verify cross-group pairings only (assertCrossGroupOnly)
3. Submit results, verify standings

**`round-robin-simultaneous.spec.ts`**:
1. Create RR (mode: simultaneous), 5 players, set host player
2. Verify host plays all opponents (assertHostPlaysAll)
3. Submit results

**`round-robin-manual.spec.ts`**:
1. Create RR (mode: manual), 4 players
2. Generate round 1 (empty), manually add pairings via editPairings()
3. Submit results, repeat

**`swiss-team.spec.ts`**:
1. Create SWISS_TEAM (boardCount: 4, 3 rounds)
2. Add 16 players, create 4 teams, assign 4 members each
3. Generate rounds → submit board results
4. Verify team standings with team tiebreaks

**`rr-team.spec.ts`**:
1. Create RR_TEAM (boardCount: 2), 6 players, 3 teams
2. Generate all rounds, submit board results per round
3. Verify team standings

**`wam.spec.ts`** — WAM group-based round-robin:
1. Create ROUND_ROBIN tournament (rrMode not relevant — WAM uses its own pairing logic)
2. Add 14 players with groups pre-assigned (group A: 6, group B: 4, group C: 4)
   - Use `.withGroup('A')`, `.withGroup('B')`, `.withGroup('C')`
   - Some players with joker points (50, 100, 150)
3. Generate rounds — merged across groups (5 rounds for group A, 3 for B/C)
4. For each round: verify pairings are within-group only (assertWithinGroupOnly)
5. Submit results per round — rounds 4-5 only have group A pairings
6. Get standings — verify per-group rankings
7. Test the `autoAssignGroups` action (Scheveningen auto-split into A/B)
8. Additional test: 2-player group (single game), 3-player group (3 rounds with byes)

### Self-Service Tests

**`registration-flow.spec.ts`** — Full registration lifecycle:
1. Create tournament with `registrationOpen: true`, `publicSlug`, published
2. Portal driver authenticates as player email (simulates magic link)
3. Submit registration via `portalDriver.submitRegistration()` → verify status PENDING
4. Arbiter: `driver.getRegistrations(tid, 'PENDING')` → verify registration listed
5. Arbiter: `driver.approveRegistration(tid, regId)` → verify playerId returned
6. Verify player appears in `driver.getPlayers(tid)`
7. Test rejection: submit another registration → reject with note → verify REJECTED
8. Test bulk: submit 3 registrations → `driver.bulkRegistrationAction(tid, ids, 'APPROVED')` → verify all approved
9. Test deadline: set past deadline → attempt registration → verify 403
10. Test duplicate: re-register same email → verify handled

**`check-in-flow.spec.ts`** — Check-in lifecycle:
1. Create tournament with `checkInEnabled: true`, add 8 players (with emails)
2. Arbiter: `driver.manualCheckIn(tid, player1Id)` → verify check-in recorded
3. Portal: `portalDriver.authenticateAsPlayer(slug, player2Email)` → `portalDriver.selfCheckIn(slug, player2Id)` → verify method MAGIC_LINK
4. Arbiter: `driver.getCheckIns(tid)` → verify total=8, checkedIn=2
5. Arbiter: `driver.markAbsent(tid)` → verify markedInactive=6
6. Verify 6 players now have `active: false` via `driver.getPlayers(tid)`
7. Test idempotent check-in: check in same player again → verify no error

**`result-direct-submit.spec.ts`** — Player submits results directly:
1. Create tournament with `resultEntryMode: 'DIRECT_SUBMIT'`, `publicSlug`, published
2. Add 4 players with emails, generate round 1
3. Portal: authenticate as white player of pairing 1
4. `portalDriver.submitResult(slug, pairingId, playerId, 'WHITE_WIN')`
5. Verify submission status is APPROVED (immediate)
6. Arbiter: `driver.getRound(tid, 1)` → verify pairing result is WHITE_WIN
7. Submit remaining results, verify round becomes COMPLETED

**`result-both-confirm.spec.ts`** — Both players must agree:
1. Create tournament with `resultEntryMode: 'BOTH_CONFIRM'`, add players, generate round
2. Portal (white player): submit result WHITE_WIN → verify status PENDING
3. Portal (black player): authenticate, then:
   - Test confirm: `portalDriver.confirmResult(slug, submissionId)` → verify CONFIRMED → pairing result updated
4. Second pairing: white submits → black disputes:
   - `portalDriver.disputeResult(slug, submissionId)` → verify DISPUTED
   - Pairing result remains NOT_PLAYED
5. Arbiter resolves dispute: `driver.overrideResultSubmission(tid, submissionId, 'DRAW')` → verify result applied
6. Verify self-confirmation blocked: submitter cannot confirm own submission (403)

**`result-arbiter-approve.spec.ts`** — Arbiter must approve all:
1. Create tournament with `resultEntryMode: 'ARBITER_APPROVE'`, add players, generate round
2. Portal (player): submit result → verify PENDING
3. Arbiter: `driver.getResultSubmissions(tid, 1)` → verify submission listed
4. Arbiter: `driver.approveResultSubmission(tid, submissionId)` → verify result applied to pairing
5. Test override: another pairing → player submits WHITE_WIN → arbiter overrides to DRAW → verify DRAW in pairing
6. Test already-approved: attempt to approve again → verify 409

### Config Tests

**`tiebreaks.spec.ts`**: Run 3-round Swiss → set different tiebreak configs → verify standings tiebreak values change

**`categories.spec.ts`**: Add players with different birth dates → set AGE category → verify filtering

**`forbidden-pairs.spec.ts`**: Set forbidden pair → generate round → verify players not paired

**`prizes.spec.ts`**: Set prizes → retrieve → verify amounts and places

### Scale Tests

**`medium-swiss.spec.ts`**: 32 players, 7 rounds, seeded random results
**`large-swiss.spec.ts`**: 64 players, 9 rounds, seeded random results (timeout: 120s)

### Operations Tests

**`backup-restore.spec.ts`**: Create tournament with players + 2 rounds → export backup → import → verify player count, round count, results match

**`copy-tournament.spec.ts`**: Create fully configured tournament → copy → verify copy has players, tiebreaks, categories but no rounds

**`publish.spec.ts`**: Set publicSlug → publish → verify isPublished → unpublish

**`delete-round.spec.ts`**: Run 3 rounds → delete round 3 → generate new round 3

### Export Tests

**`trf-export.spec.ts`**: Complete 3-round Swiss → export TRF → verify TRF headers (012, 022, 032, 001 lines)

**`dwz-export.spec.ts`**: Complete Swiss → export DWZ XML → verify XML structure

**`excel-export.spec.ts`**: Complete Swiss → export Excel → verify binary response received

### Auth Tests

**`permissions.spec.ts`**:
- User A creates tournament → User B tries to modify → verify 403
- Unauthenticated request → verify 401
- VIEWER role cannot mutate data

---

## Implementation Order

1. **Infrastructure**: playwright.config.ts, global-setup.ts, driver interfaces, driver factory, fixtures
2. **API drivers**: ApiDriver + ApiPortalDriver implementations
3. **Data builders**: player-builder, team-builder, tournament-builder, result-generators
4. **Helpers**: assertions.ts, tournament-runner.ts
5. **`swiss-individual.spec.ts`** — validates the entire stack works end-to-end
6. **Remaining lifecycle tests**: RR modes, team modes, WAM
7. **Self-service tests**: registration, check-in, all 3 result entry modes
8. **Config + operations tests**
9. **Scale tests**
10. **Export + auth tests**

## run.sh — Convenience Runner

**File: `e2e/run.sh`** — Executable script with precondition checks and driver selection.

```bash
#!/usr/bin/env bash
# Usage: ./e2e/run.sh [--driver api|ui] [--headed] [-- <playwright args>]
# Default driver: api
# Examples:
#   ./e2e/run.sh                          # Run all tests with API driver
#   ./e2e/run.sh --driver ui              # Run all tests with UI driver (browser)
#   ./e2e/run.sh --driver ui --headed     # UI tests with visible browser
#   ./e2e/run.sh -- --grep "swiss"        # Pass args to playwright
#   ./e2e/run.sh -- tests/lifecycle/      # Run specific test folder
```

**Precondition checks** (exits with clear fix instructions on failure):

1. **Node.js installed**: `command -v node` → suggests installing Node
2. **Dependencies installed**: checks `node_modules/.package-lock.json` exists → suggests `npm install`
3. **Playwright installed**: checks `node_modules/@playwright/test` → suggests `npm install -D @playwright/test`
4. **Playwright browsers** (UI driver only): `npx playwright install --dry-run chromium` → suggests `npx playwright install chromium`
5. **PostgreSQL running**: `docker compose ps --status running` checks for postgres service → suggests `docker compose up -d`
6. **Database migrated**: `npx prisma migrate status` → suggests `npx prisma migrate deploy`
7. **bbpPairings binary** (for Swiss pairing): checks `./bin/bbpPairings` exists → suggests `npm run install-bbp`
8. **Next.js dev server** (optional check): if not running on :3000, prints info that Playwright will start it automatically

**Driver selection**:
- `--driver api` (default): Sets `E2E_DRIVER=api`, no browser needed
- `--driver ui`: Sets `E2E_DRIVER=ui`, checks browser installed, passes `--project=ui`
- `--headed`: Passes `--headed` to Playwright (only with UI driver)

**Environment setup**:
- Sources `.env` if present (DATABASE_URL, etc.)
- Sets `E2E_DRIVER` env var
- Sets `BASE_URL` to `http://localhost:3000` if not already set

**Passes remaining args to Playwright**: Everything after `--` goes to `npx playwright test`

**CI-friendly**: Detects `CI=true` env var and:
- Skips interactive prompts
- Uses `--reporter=github` for CI
- Runs `npx prisma migrate deploy` automatically
- Exits non-zero on any precondition failure

## npm Scripts Addition

```json
{
  "test:e2e": "./e2e/run.sh",
  "test:e2e:api": "./e2e/run.sh --driver api",
  "test:e2e:ui": "./e2e/run.sh --driver ui"
}
```

## Playwright Config — Driver-Aware Projects

**File: `e2e/playwright.config.ts`**

```typescript
const DRIVER = process.env.E2E_DRIVER || 'api';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  retries: process.env.CI ? 2 : 1,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:3000',
    extraHTTPHeaders: { Accept: 'application/json' },
  },

  projects: [
    {
      name: 'api',
      testDir: './tests',
      // API-only: no browser, uses APIRequestContext
    },
    {
      name: 'ui',
      testDir: './tests',
      use: { browserName: 'chromium', headless: !process.env.HEADED },
    },
  ].filter(p => p.name === DRIVER),

  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
```

## Dependencies to Install

```bash
npm install -D @playwright/test
```

## Verification

After implementation:
1. `chmod +x e2e/run.sh`
2. `./e2e/run.sh` — runs all tests with API driver, checks all preconditions first
3. `./e2e/run.sh --driver ui --headed` — runs with visible browser
4. Verify parallel execution (4 workers, no flakiness)
5. Check scale tests complete within timeout
6. In CI: `CI=true ./e2e/run.sh` — auto-migrates, uses CI reporter
