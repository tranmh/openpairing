# TRF Import — Mode A (new tournament)

## Context

Arbiters today create tournaments by hand or by running pairings from scratch. When a tournament was previously paired in Swiss-Manager, SwissChess, Lichess, JaVaFo, bbpPairings, or chess-results.com, they have a FIDE TRF file in hand and want to land in this app with the tournament already populated — players, rounds, results, all of it.

Mode A creates a NEW tournament from a TRF upload. Scope is **individual tournaments only**: SWISS and ROUND_ROBIN. Team variants (SWISS_TEAM, RR_TEAM) are deferred to a follow-up — TRF26 team blocks add Team + TeamMember + TeamPairing + BoardPairing wiring (~+1.5d) and v1's user demand is overwhelmingly individual. WAM, KNOCKOUT, KNOCKOUT_TEAM are excluded with concrete cause: WAM is a DSB evaluation method (no TRF concept); knockout has no bracket-slot encoding in the TRF spec.

Parser already exists: `@echecs/trf` v3.1.1 (already a dep) exports a spec-compliant `parse()`. We own only the *mapping layer* (TRF Tournament → DB rows) and the upload UI.

## Scope confirmed with user

- Types: SWISS + ROUND_ROBIN only.
- Detection: auto-detect format with override on a preview screen.
- Entry point: button on `/tournaments` dashboard, next to existing "Import Backup".

## Architecture

Three layers, each independently testable:

1. **Pure transform** (`src/lib/trf/`) — `parse()` output → plain JS shape ready for `tournamentFormSchema.parse()` + Prisma create. Zero DB calls. Returns warnings array for non-fatal issues.
2. **API route** (`src/app/api/tournaments/trf-import/route.ts`) — multipart/form-data POST, auth, size/shape validation, single `db.$transaction` that creates Tournament + Players + Rounds + Pairings + default TiebreakConfigs. Mirrors `src/app/api/tournaments/import/route.ts` (backup import).
3. **UI dialog** (`src/components/tournament/trf-import-dialog.tsx`) — 3-step: upload → preview (with type override + warnings) → confirm. Mirrors `src/components/rating-list/national-import.tsx`.

## Files to create

```
src/lib/trf/
  result-mapping.ts          ResultCode → GameResult (truth table)
  detect-format.ts           SWISS vs ROUND_ROBIN heuristic
  validation.ts              Pre-transform structural rejections (team data, size limits)
  transform.ts               trfToTournamentInput() — the core function
  __tests__/
    result-mapping.test.ts
    detect-format.test.ts
    validation.test.ts
    transform.test.ts
    fixtures/
      real/                  Real TRFs downloaded from each producer (committed to repo)
        bbppairings/         From BieremaBoyzProgramming/bbpPairings/test/tests/
        echecs-trf/          From mormubis/trf/src/__tests__/fixtures/
        javafo/              JaVaFo sample TRFs
        lichess/             Lichess Swiss exports (real public tournaments)
        swiss-manager/       Swiss-Manager TRF16 exports (e.g. chess-results archive)
        swisschess/          SwissChess TRF exports (community-sourced)
      crafted/               Hand-crafted edge-case files
        asymmetric.trf       P1/P2 disagree on result
        bare-dash-bye.trf    SwissChess withdrawal quirk
        unknown-opponent.trf Result references missing player
        partial-round.trf    Final round half-complete (status promotion test)
        duplicate-names.trf  Two "John Smith" players
        oversize.trf         > 1 MB (size-cap test)
        team-data.trf        TRF26 with `013` team blocks (rejection test)

src/lib/validations/
  trf-import.ts              Zod schema for the multipart payload (file + flags)

src/app/api/tournaments/trf-import/
  route.ts
  __tests__/route.test.ts

src/components/tournament/
  trf-import-dialog.tsx
```

## Files to modify

- `src/app/(dashboard)/tournaments/page.tsx` — add "Import TRF" button next to "Import Backup".
- `messages/en.json` and `messages/de.json` — translation keys under `tournament.trfImport.*`.

## Files NOT to touch

The import path is parallel to engine-driven round creation, not a refactor.

- `src/app/api/tournaments/[id]/rounds/route.ts` (engine-driven; remains the only write path for engine-generated rounds)
- `src/lib/pairing/` (bbpPairings adapter)
- `src/app/api/tournaments/route.ts` (manual creation)
- `src/app/api/tournaments/import/route.ts` (backup JSON import)
- `prisma/schema.prisma` — no schema changes needed.

## Reused utilities (do not duplicate)

- `tournamentFormSchema` from `src/lib/validations/tournament.ts` — same Zod schema as manual creation, reused as-is.
- `toTournamentDbData()` from `src/lib/validations/tournament-data.ts` — date normalization + publicSlug generation.
- Default tiebreak seeding pattern from `src/app/api/tournaments/route.ts` (POINTS, BUCHHOLZ, SONNEBORN_BERGER for individual).
- `requireAuth()` + role check pattern from `src/app/api/tournaments/import/route.ts`.
- `parse()` and types from `@echecs/trf`.

## Core function signature

```ts
// src/lib/trf/transform.ts
export interface TrfTransformOptions {
  ratedFide?: boolean;          // user toggle in dialog
  ratedNational?: boolean;
  fallbackName?: string;
  typeOverride?: "SWISS" | "ROUND_ROBIN";
}

export interface TrfImportInput {
  tournament: TournamentFormValues;
  players: Array<PlayerFormValues & { startingRank: number; pairingNumber: number }>;
  rounds: Array<{
    roundNumber: number;
    status: RoundStatus;          // COMPLETED if all results in, else IN_PROGRESS
    pairings: Array<{
      boardNumber: number;
      whitePairingNumber: number;
      blackPairingNumber: number | null;   // null = bye
      result: GameResult;
      isManual: false;
    }>;
  }>;
  warnings: TrfWarning[];
}

export function trfToTournamentInput(
  trf: TrfTournament,
  opts?: TrfTransformOptions,
): TrfImportInput;
```

The transform walks players in pairing-number order. To avoid double-emission, a pairing is canonicalized by the lower-numbered player's row (or by the bye-side row when `opponentId` is `0000`/null). Cross-checks the partner's row for symmetry; mismatches surface as `ASYMMETRIC_RESULT` warnings (lower number wins).

## Result-code mapping (the tricky table)

`+`/`-` are overloaded — they mean forfeit win/loss when there's an opponent and full-/zero-point bye when there isn't. Full table lives in `src/lib/trf/result-mapping.ts`:

| color | result    | hasOpponent | GameResult         |
|-------|-----------|-------------|--------------------|
| w     | 1         | true        | WHITE_WIN          |
| w     | 0         | true        | BLACK_WIN          |
| w     | =, D      | true        | DRAW               |
| w     | +, W      | true        | WHITE_WIN_FORFEIT  |
| w     | -, L      | true        | BLACK_WIN_FORFEIT  |
| w     | F         | true        | DOUBLE_FORFEIT     |
| b     | 1         | true        | BLACK_WIN          |
| b     | 0         | true        | WHITE_WIN          |
| b     | =, D      | true        | DRAW               |
| b     | +, W      | true        | BLACK_WIN_FORFEIT  |
| b     | -, L      | true        | WHITE_WIN_FORFEIT  |
| both rows | -, L on both sides | true | DOUBLE_FORFEIT (both lost by forfeit; no ASYMMETRIC_RESULT) |
| b     | F         | true        | DOUBLE_FORFEIT     |
| -     | H         | false       | HALF_POINT_BYE     |
| -     | U, F, +   | false       | BYE (TRF16: F = full-point bye) |
| -     | Z         | false       | ZERO_POINT_BYE     |
| -     | -         | false       | ZERO_POINT_BYE + warning `BARE_DASH_AS_WITHDRAWAL` (SwissChess quirk) |

## Format detection (`detect-format.ts`)

1. If TRF26 `tournamentType` field is present, regex-match (`/swiss/i` → SWISS, `/round[- ]?robin|berger/i` → ROUND_ROBIN).
2. Else: round-robin if `rounds === n-1` (even n), `rounds === n` (odd n), or doubled values (2*(n-1), 2*n). Else SWISS.
3. n ≤ 1: SWISS (degenerate).

User can override on the preview screen.

## API route shape

`POST /api/tournaments/trf-import`, `runtime: "nodejs"`, `maxDuration: 60`.

Constraints (pre-transform):
- File size ≤ 1 MB → 413 otherwise.
- Player count ≤ 2000 → 400 otherwise.
- Round count ≤ 50 → 400 otherwise.
- Team data present (`trf.teams?.length > 0`) → 400 with explicit message "Team tournaments not supported in this import mode."

Transaction: `db.$transaction(async tx => { ... }, { timeout: 30_000, maxWait: 5_000 })`. Sequential `tx.player.create` (need returned IDs) — bump timeout to 60_000 if profiling shows pain at 2000 players. Tiebreak configs seeded per existing pattern.

Response:
- `201 { id, publicSlug, warnings }` on success
- `400 { error, details }` on parse / validation failure
- `401` / `403` for auth, `413` for oversize, `500` otherwise

## Edge cases handled (with detection + action)

| Case | Action |
|------|--------|
| Missing `pairingNumber` | Skip player, emit `MISSING_RANK` |
| Result references unknown opponent | Skip pairing, emit `UNKNOWN_OPPONENT` |
| Asymmetric results between two rows | Take lower-numbered player's claim, emit `ASYMMETRIC_RESULT` |
| TRF declares more rounds than have results | Emit `ROUND_COUNT_MISMATCH`; persist declared count on tournament; only create rounds that have results |
| Round partially complete | Round status = IN_PROGRESS instead of COMPLETED |
| Duplicate names | Keep both, emit `DUPLICATE_NAME` (informational) |
| Missing dates / rating | Persist null/0, emit `MISSING_DATE` / `MISSING_RATING` |
| SwissChess alt-form bye (`H` alone) | `@echecs/trf` already normalizes both forms; mapping table handles |
| Bare `-` for withdrawal | ZERO_POINT_BYE + `BARE_DASH_AS_WITHDRAWAL` warning |
| Empty TRF / parse errors | 400 with parser error details |

## Explicit non-features (justified drops)

- `acceleratedRounds[]`, `prohibitedPairings[]` — engine inputs only; meaningless for already-paired games.
- `byes[]` allocated-byes table — completed games come from `results[]`; allocation history isn't needed.
- `abnormalPoints[]` — recomputed from results; user can add `pointsAdd` manually if needed.
- `comments[]` and `pairingController` — fold into `tournament.remarks` as `"Imported from TRF | controller: <name> | <comments>"`.
- Structured time-control parsing — `tournament.timeControl` is `String?`; pass through unchanged.

## Test fixture sourcing (real TRFs, committed to repo)

Each producer gets at least one real-world TRF downloaded into `src/lib/trf/__tests__/fixtures/real/<producer>/`. Source list:

- **bbpPairings** — clone `BieremaBoyzProgramming/bbpPairings`, take 3 inputs from `test/tests/` covering Swiss varieties (e.g. `dutch_2025_C5.input`, `issue_7.input`, `issue_15.input`).
- **@echecs/trf** — pull from `mormubis/trf` repo's `src/__tests__/fixtures/`: a JaVaFo sample, a `grandmommyscup.trf` real event, and the TRF26 sample (`trf26_team.trf` — even though we reject teams, having the fixture lets us verify the rejection path).
- **JaVaFo** — Roberto Ricca's site publishes sample inputs; grab one Swiss sample.
- **Lichess** — export a real public Lichess Swiss tournament (e.g. a recent monthly arena's TRF). Strip any PII-sensitive fields if needed but keep the pairing data intact.
- **Swiss-Manager** — chess-results.com archive hosts thousands of TRF16 exports (e.g. a national open). Pick a small one (<50 players, <9 rounds) for a snappy test.
- **SwissChess** — harder; forums (e.g. SchachBundesliga, kleineme's reports on Lichess forums) attach example files. If unobtainable, document the gap and craft a fixture replicating the known SwissChess quirks (alt-form bye AND main-form bye in the same file).

License/attribution: each fixture gets a `README.md` in its folder noting source URL, date downloaded, and (where applicable) license. TRF files themselves are public-record tournament data — fine to commit.

Per-producer smoke test (parametrized): for each fixture file, assert `(parse() succeeds, players.length matches expected, rounds.length matches expected, transform produces no fatal errors, warnings.length ≤ documented quirks)`. Expected counts live in a sibling `expectations.json` per fixture folder.

## Test plan (~22 scenarios, TDD-first)

**`result-mapping.test.ts` (8):** white/black wins · white/black losses · draws (`=`, `D`) · forfeit wins (`+`, `W`) preserve color · forfeit losses (`-`, `L`) flip · `F` with opponent → DOUBLE_FORFEIT · byes (`H`/`U`/`Z`/`+` rare) · bare `-` → ZERO_POINT_BYE + warning.

**`detect-format.test.ts` (4):** explicit "Swiss-System" → SWISS · explicit "Round Robin"/"Berger" → ROUND_ROBIN · 8 players + 7 rounds → ROUND_ROBIN · 100 players + 9 rounds → SWISS.

**`transform.test.ts` (8, fixture-driven, using real downloaded TRFs):** Swiss-Manager 7r real export · SwissChess bare-dash bye (real or replicated) · Lichess Round-Robin real export · crafted asymmetric P1/P2 · crafted unknown-opponent · crafted declared-rounds > result-rounds · crafted duplicate-names · crafted partial final round (IN_PROGRESS).

**Real-fixture smoke tests (≥6, parametrized):** one per producer folder under `fixtures/real/`. Each asserts parse + transform succeed and counts/warnings match the sibling `expectations.json`. Failure here means a real-world TRF in the wild broke us — block the PR.

**`validation.test.ts` (3):** team TRF rejected · 2001 players rejected · empty `players[]` rejected.

**`route.test.ts` (5):** 401 unauthenticated · 403 VIEWER · 201 happy path (DB rows asserted) · 400 malformed · 413 oversize.

Plus 6 fixture smoke tests (one per real-world producer) parametrized to assert `(playerCount, roundCount, maxWarnings)`.

Implementation order strictly follows test files (red → green per the user's TDD preference).

## UI dialog flow

1. **Upload**: drag-drop or file picker, accepts `.trf`/`.txt`. Reads via `FileReader`, calls `parse()` client-side for instant preview.
2. **Preview**: shows name, format (auto-detected, with `<Select>` override), player count, round count, dates, expandable warnings list. Toggles for `ratedFide`/`ratedNational`.
3. **Confirm**: posts multipart/form-data. On 201, redirects to `/tournaments/{id}`. Server-side warnings shown via `sonner.toast.success(..., { description })`.

Server re-parses the file; client-derived warnings are never trusted.

## Risk callouts

- **Transaction timeout**: 100p × 9r ≈ 913 statements. Set `{ timeout: 30_000 }`; bump to 60_000 if profiling 2000-player imports shows pressure.
- **Browser-side `parse()`**: `@echecs/trf` declares zero deps and is pure JS — should bundle fine. Verify on dialog implementation.
- **`tournamentFormSchema` drift**: reusing the same schema means any future required field added there must also be filled in by the transform. Keep transform.ts close to the schema; tests catch missing fields immediately.

## Verification

End-to-end:

1. `npm test src/lib/trf` — all unit tests green.
2. `npm test src/app/api/tournaments/trf-import` — route tests green.
3. `npm run dev` — open `/tournaments`, click "Import TRF":
   - Upload a Swiss-Manager fixture → confirm tournament appears with correct players/rounds/results, scores match TRF.
   - Upload a SwissChess fixture with a bare-dash bye → confirm `BARE_DASH_AS_WITHDRAWAL` warning shown in dialog and as toast description.
   - Upload a Lichess RR fixture → confirm auto-detection sets ROUND_ROBIN.
   - Upload a malformed TRF → confirm clean error message, no DB row created.
   - Upload an oversized file (>1 MB) → confirm 413.
4. `npm run lint` and `npm run build` clean.
5. After approval, this plan ships to `docs/plans/trf-import-mode-a.md` (per project convention) before implementation begins.

## Estimated effort

~3 days (up from 2.5d to account for real-fixture sourcing and per-producer smoke tests):
- Day 0.5: source and download real TRFs from each producer; commit to `fixtures/real/` with `expectations.json` and per-folder `README.md`.
- Day 1: result-mapping + detect-format + validation + transform (TDD with real and crafted fixtures).
- Day 1: API route + route tests + UI dialog.
- Day 0.5: translations, polish, edge-case sweep, manual smoke run on each real fixture.
