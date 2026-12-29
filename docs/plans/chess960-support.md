# Chess960 (Fischer Random) Support

## Context

Add Chess960 as a variant option for tournaments in OpenPairing2. Decided with the user:
- Chess960 is a **flag on existing tournaments** — all seven tournament types supported, no exclusions (pairing engines, ratings, colors, seeding, TRF are all orthogonal to the variant).
- **Position-assignment mode chosen per tournament**: one position for the whole tournament, one per round (common OTB mode), or one per game/board.
- Positions are **drawn randomly at pairing time, with arbiter manual override** (SP number 0–959 or FEN).
- Display = **SP number + FEN + static board diagram** on arbiter view, public view, kiosk, and print.
- **Ratings/seeding unchanged** — existing FIDE/DWZ ratings are used.

Work in a git worktree (repo convention). Commit this plan to `docs/plans/chess960-support.md` as step 1.

## Key design decisions

- **Store only the SP number (0–959, Scharnagl numbering)**; FEN derived at render time → consistency can't break, one nullable `Int` per level.
- **Three storage levels, one per mode**: `Tournament.chess960Sp`, `Round.chess960Sp`, `Pairing.chess960Sp` + `BoardPairing.chess960Sp` (team boards). A single `resolveChess960Sp()` helper picks the right one everywhere.
- **FEN format**: emit Shredder-FEN castling (`w HAha -`); accept Shredder and X-FEN/`KQkq` on input.
- **Self-built Scharnagl module** (~80 LOC pure bijective code, exhaustively testable over all 960). Justified exception to "don't reinvent": `chess.js` has no SP↔arrangement API and is heavy; the `fischer960` npm package is unmaintained and lacks the FEN-legality + SP-back-derivation shape we need.
- **Self-built static SVG board diagram**: we only render a static start position — no interaction. Server-renderable, prints natively, works in the chrome-less kiosk; vendored vector piece paths render deterministically in screenshot snapshots (Unicode glyphs are font-dependent → flaky snapshots). `react-chessboard` is client-only and drag-oriented — overkill.
- **Override granularity in GAME mode**: per single game (`pairingId`/`boardPairingId`) plus a round-scoped "redraw all".
- **Draw timing**: inside the same transaction that creates rounds/pairings. Formats that create all rounds up-front (RR, WAM group phase) get future positions early — accepted trade-off, mitigated by the redraw action and by public surfaces only showing the selected round. (Timed/secret reveal = separate plan.)
- **KO tiebreak sub-rounds and WAM-KO rounds** are ordinary `Round` rows in the same route — they flow through the same stamping helper (ROUND mode: fresh draw per sub-round; TOURNAMENT: reuse; GAME: per game).

## 1. Schema (`prisma/schema.prisma`)

```prisma
enum Chess960Mode { TOURNAMENT  ROUND  GAME }

// Tournament (after clubProtectionMinScore, ~line 569):
chess960      Boolean       @default(false)
chess960Mode  Chess960Mode  @default(ROUND)
chess960Sp    Int?          // TOURNAMENT mode: the single drawn SP

// Round (next to wamPhase/koBracketType, ~line 767):
chess960Sp    Int?

// Pairing and BoardPairing:
chess960Sp    Int?
```

Plus `CHESS960_POSITION_SET` on `enum AuditEventType` (line 326). Migration: `npx prisma migrate dev --name add_chess960_support`.

**Migration impact**: purely additive — 6 columns (constant defaults / nullable → metadata-only on PG16, no table rewrite, millisecond ACCESS EXCLUSIVE locks), 1 new enum type, 1 enum value. No backfill; existing rows mean "not Chess960", which is correct. Rollback: drop the 6 columns + `DROP TYPE "Chess960Mode"`; the added `AuditEventType` value can't be dropped (Postgres) — harmless. Data loss on rollback limited to drawn positions.

## 2. New pure module `src/lib/chess960/`

- `scharnagl.ts` — `spToBackRank(sp)`, `spToFen(sp)` (Shredder-FEN), `fenToSp(fen): number | null` (validates a *legal 960 start*: piece multisets, mirrored black rank, full pawn ranks, empty middle, opposite-color bishops, king strictly between rooks; back-derives SP via a built-once 960-entry lookup), `isStandardStart(sp)` → `sp === 518`.
- `draw.ts` — `drawSp()` via `node:crypto` `randomInt(0, 960)` (not `Math.random`).
- `resolve.ts` — `resolveChess960Sp({tournament, round?, game?})` precedence helper; `null` when disabled/undrawn.
- `stamp.ts` — the single generation hook: `stampChess960Positions(tx, tournament, roundIds)`. No-op when off; TOURNAMENT draws once if null; ROUND draws per round; GAME loads pairings + teamPairings.boardPairings and draws per row, skipping byes.

## 3. Generation hooks

- `src/app/api/tournaments/[id]/rounds/route.ts` — 18 `tx.round.create` sites collapse into ~12 transaction-level `stampChess960Positions` calls (one per branch, after pairings exist): RR manual/standard/Scheveningen/simul, SWISS, SWISS_TEAM, RR_TEAM, WAM group + KO phase, KO individual (R1/advance/double-elim/grand-final-reset/third-place), KO team, KO tiebreak sub-rounds.
- `.../rounds/[roundNumber]/regenerate/route.ts` — ROUND-mode SP survives on the Round row; GAME mode re-stamps after pairing recreation.
- `.../rounds/[roundNumber]/pairings/route.ts` — manual pairing creation: stamp new pairing in GAME mode.
- **Round-trip plumbing**: `src/lib/backup.ts` snapshots + `restore/route.ts` + `tournaments/import/route.ts` carry the new fields; `copy/route.ts` copies `chess960` + `chess960Mode` but **not** `chess960Sp` (fresh draw). TRF import: no change (TRF has no variant).

## 4. Validation (`src/lib/validations/`)

- `tournament.ts`: `chess960`, `chess960Mode`, `chess960Sp` (int 0–959, nullable) + `superRefine` mirroring the `clubProtection` pattern (line ~138): `chess960Sp` requires `chess960 && chess960Mode === "TOURNAMENT"`. Defaults in `tournamentDefaults`.
- New `chess960.ts`: override payload — exactly one of `sp` | `fen` | `redraw`; `fen` must pass `fenToSp()` (error key `chess960.invalidFen`); route normalizes FEN→SP before persisting; `pairingId`/`boardPairingId` mutually exclusive, GAME mode only.

## 5. API

- `PUT /api/tournaments/[id]` — new fields flow through schema + update data (follow `clubProtectionUntilRound`). Guard: forbid changing `chess960`/`chess960Mode` once rounds exist.
- **New** `PUT /api/tournaments/[id]/rounds/[roundNumber]/starting-position` (sibling of `regenerate/`, via `add-api-route` skill): `requireTournamentAccess` → mode/scope compatibility checks → reject `COMPLETED` rounds → persist → audit `CHESS960_POSITION_SET` (src/lib/audit/) → return `{ sp, fen }` (or `{pairingId, sp}[]` for redraw-all). i18n errors: `notEnabled`, `roundCompleted`, `invalidFen`, mode mismatch.
- **Read surfaces**: add `chess960Sp` to round/pairing selects in the round GET route, public page queries, and `src/lib/kiosk/snapshots.ts` (plus tournament-level chess960 fields in the snapshot).

## 6. UI — new `src/components/chess960/`

`piece-paths.ts` (vendored cburnett SVG paths, attribution header) · `board-diagram.tsx` (pure SVG, Server-Component-safe, `{sp, size?}`) · `position-card.tsx` (SP + FEN + diagram + copy-FEN) · `chess960-badge.tsx` · `position-override-dialog.tsx` (Zod + RHF + sonner → new endpoint).

Wiring:
- **Settings form** `src/components/tournament/tournament-form.tsx`: toggle + mode select + SP input (TOURNAMENT mode), near `accelerationType`/`initialColor`; disabled once rounds exist. Sweep sibling fields for help-text parity.
- **Arbiter**: `src/components/pairing/pairings-view.tsx` (round-header `PositionCard` + override for ROUND/TOURNAMENT; per-row SP chip + override in GAME), `team-pairings-view.tsx`, `knockout-view.tsx`/`bracket-tree.tsx`.
- **Public**: `src/app/public/tournaments/[slugOrId]/pairings/page.tsx` tables + `bracket/page.tsx`; badge in `public-tournament-chrome.tsx` (next to `fideRatedBadge`) and `tournament-hero.tsx`.
- **Kiosk**: `src/components/kiosk/views/pairings-view.tsx`, `ko-bracket-view.tsx`, badge in `kiosk-shell.tsx`.
- **Print**: `src/components/reports/pairings-report.tsx` + `report-header.tsx` badge; diagram below header (ROUND/TOURNAMENT) or SP column (GAME).
- QA harness per `src/components/CLAUDE.md`: `docs/qa/chess960.md`, axe, screenshot snapshots, i18n parity.

## 7. Exports

- **TRF**: no functional change — TRF16 has no variant field (FIDE rates 960 through the same report). Optional `### Chess960` comment line next to the FIDE Event Code carrier in `src/lib/export/trf-export.ts`.
- **Excel** (`src/lib/export/excel.ts`): "SP / Start-FEN" column on pairings/results sheets when `chess960` (per-round / per-row / header note by mode).

## 8. i18n

New `chess960` namespace in `messages/de.json` + `en.json` (badge, mode labels/help, SP/FEN labels, override dialog, redraw, copyFen, standardPositionHint, errors). Remaining locales via `scripts/i18n/run_all.sh`; parity enforced by `src/lib/i18n/__tests__/parity.test.ts`.

## 9. Tests (TDD — failing tests first)

1. `src/lib/chess960/__tests__/scharnagl.test.ts`: anchors SP 518 = `RNBQKBNR` (classical), SP 0 / 959 vs. the chessprogramming.org reference table (cite URL); exhaustive 0–959 sweep (bijectivity, king-between-rooks, opposite-color bishops, distinctness); `fenToSp` rejections + X-FEN/Shredder acceptance.
2. `draw.test.ts` (bounds + variability), `resolve.test.ts` (precedence), `stamp.test.ts` (mocked tx: no-op/once-only/per-round/per-game incl. boardPairings + bye skip).
3. Validation tests (`chess960.ts` + tournament superRefine).
4. Route tests: override endpoint (auth, mode mismatch, FEN normalization, redraw, completed-round, audit row) + one round-generation test per representative branch (SWISS ROUND, SWISS_TEAM GAME, KO tiebreak sub-round, RR all-up-front).
5. e2e: one `api`-project spec (create → pair → assert SP → override by FEN → assert), one `ui` screenshot spec of the public pairings page with diagram.

## 10. Ordered steps

1. Worktree + commit plan to `docs/plans/chess960-support.md`.
2. Failing tests → implement `src/lib/chess960/` (scharnagl, draw, resolve).
3. Schema + migration + `npx prisma generate`.
4. `stamp.ts` (tests first) → wire rounds/regenerate/manual-pairing call sites.
5. Zod schemas + tournament PUT fields + mode-lock guard.
6. New starting-position route + audit event.
7. Backup/restore/copy/import plumbing.
8. Read surfaces (round GET, public queries, kiosk snapshots).
9. UI components + all surface wiring + i18n DE/EN + locale pipeline.
10. Excel column (+ optional TRF comment).
11. e2e, `docs/qa/chess960.md`, axe/screenshots; `npm test`, `npm run lint`, `npm run test:e2e:api`.

## Out of scope

PGN/game-score recording (no PGN in repo) · separate 960 ratings · move/castling legality (start-position legality only) · TRF variant signaling beyond a comment · timed/secret position reveal for pre-generated rounds · interactive board · double-elim team KO (already rejected by engine).

## Verification

- `npx vitest run src/lib/chess960 src/lib/validations` — unit layer.
- `npm run test:e2e:api` — round-generation stamping + override endpoint end-to-end.
- Manual: `npm run dev` → create a Chess960 SWISS (ROUND mode) → pair round 1 → diagram on arbiter/public/kiosk/print views → override via FEN of SP 518 → "standard position" hint appears → repeat with a SWISS_TEAM in GAME mode (per-board chips).
- i18n parity test + screenshot/axe snapshots per components QA harness.
