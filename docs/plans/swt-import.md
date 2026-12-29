# SwissChess `.SWT` tournament importer (route + UI dialog + MCP)

## Context

OpenPairing cannot import a SwissChess tournament file. SwissChess events arrive only
through a TRF export. A working binary decoder exists, but only as a dev script
(`scripts/decode-swt.ts`, "not product code"), built to turn the 28 Altbach 2026 files
into pseudonymized e2e fixtures. The MCP catalogue wrongly claims a `.swt` import
exists: `src/lib/mcp/api-catalog.ts:298` describes `swi-import` as "Swiss-Manager
.swi/.swt", while that route parses portal64godwz SWI-XML only.

Goal: an arbiter uploads a `.SWT` file (browser dialog, REST, or MCP) and gets a new
tournament with players, rounds and results — finished or still in progress.

Decisions taken with the user:
- Surfaces: REST route + MCP + UI dialog.
- Real-file tests use **pseudonymized `.SWT` binaries**; `docs/tournaments/` is left alone.
- A tournament in progress is **imported as in progress** (open round kept as paired).

Scope: individual **SWISS** and **ROUND_ROBIN** only. Exclusions, concretely:
- `WAM`: SwissChess stores each WAM group as its own round-robin file; one file = one
  `ROUND_ROBIN` tournament (same rule as the TRF / SWI importers, `typeOverride`
  SWISS | ROUND_ROBIN).
- `KNOCKOUT`, `SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`: the layout is verified only
  against individual Swiss / round-robin files; no team or bracket structure is known.
  A file that does not match the size formula is rejected with an explained 400.

## Workflow

- Work in a git worktree (`swt-import`), never the main checkout.
- Per the user's standing preference: implementation by Opus agents per phase, review in
  Fable at the end; code, commits and comments in English.
- First commit: copy this plan to `docs/plans/swt-import.md`.
- No Prisma migration (all columns used already exist).

## Design

Copy the **SWI importer pattern**: pure parser → `TrfImportInput` → `persistTrfImportInput`.
Three of the four existing importers work this way; the backup-JSON path is not used.

### Phase 1 — decoder into `src/lib/parsers/swt/`

Move the pure binary part of `scripts/decode-swt.ts` (lines 43–279: `OFF`, sizes,
`expectedSize`, `SwtCard`/`SwtEntry`/`SwtFile`, `decodeSwt`, `isByeDummy`,
`extractRounds`) into:

- `src/lib/parsers/swt/decode.ts` — bytes → `SwtFile`. Takes `Uint8Array`, no `node:fs`.
- `src/lib/parsers/swt/rounds.ts` — `SwtFile` → rounds (games, byes, absent), results typed
  with Prisma's `GameResult`.
- `src/lib/parsers/swt/transform.ts` — → `TrfImportInput` (`src/lib/trf/transform.ts:36-68`).
- `src/lib/parsers/swt/index.ts` — `parseSwt(bytes, options): { ok, input | error }`.

`scripts/decode-swt.ts` then imports the decoder from `src/lib/parsers/swt` and keeps only
the pseudonymizer, fixture builder and CLI. Its test keeps passing.

Changes the product decoder needs (each with a crafted test):

1. **Header metadata** (offsets seen in three real files; implementer pins exact field
   widths by hexdump of `docs/tournaments/*.SWT` and documents them in the layout comment):
   title @245 (short title @790 as fallback), place @831, start date @1055, end date
   @1076 (`DD.MM.YYYY` → reuse `normalizeDate`, `transform.ts:258`), federation @1160,
   chief arbiter @872. Name falls back to `fallbackName`, then the upload's file name.
2. **Text as cp1252** via `new TextDecoder("windows-1252")` (no `Buffer`).
3. **Open rounds**: a game whose two result bytes are both 0 → `NOT_PLAYED`; the round is
   `PAIRED` (no result yet) or `IN_PROGRESS` (some results), else `COMPLETED`. Loop over
   `roundsPaired`; `tournament.rounds` = planned rounds from the header so
   `inferTournamentStatus` (`transform.ts:165`) yields IN_PROGRESS.
4. **Bounds**: reject `rounds`/`entries` of 0, `roundsPaired > rounds`, more than
   `MAX_PLAYERS` (2000) / `MAX_ROUNDS` (50) (`src/lib/trf/validation.ts`), colour codes
   outside 0–4, opponent numbers out of range. All failures are a typed
   `SwtParseError { code, message, round? }`, never a raw `TypeError`.
5. **Bye dummy**: keep the "spielfrei" name rule (the only verified one) but compare
   case-insensitively and trimmed; a bye is a pairing with `blackPairingNumber: null` and
   `BYE` / `HALF_POINT_BYE` / `ZERO_POINT_BYE`. The dummy is not a player; starting ranks
   are renumbered without it.
6. **Absent players** (colour 0): no pairing row. Round status is computed from the paired
   cards only (see 3), not from "every player has a row".
7. **Player fields**: name ("Last,First" kept as SwissChess wrote it), club, DWZ →
   `ratingNational`, Elo → `ratingInternational`, FIDE id, DSB id → `nationalId`,
   federation, sex, birth year → `birthDate` (year-only form of `normalizeDate`; a full
   `DD.MM.YYYY` is parsed as a date, not as a day number), withdrawn → `active: false`.
   ZPS / member number: map only if an existing Player column fits (check how the DSB
   rating-list add-player flow fills `clubNumber` / `pkz`); otherwise leave out and say so.
8. **Warnings** (`TrfWarning`): header date missing, name taken from fallback, withdrawn
   players count, unknown bytes ignored is *not* a warning.

### Phase 2 — writer gap in `src/lib/ingest/persist.ts`

`persistTrfImportInput` writes only nine player columns (lines 74–87, and the refresh twin
at 211–222): `club`, `nationalId`, `clubNumber`, `active` are dropped. Extend
`TrfImportPlayer` with these optional fields and write them in both blocks. This also
fixes the `club` the SWI importer already sets and loses. TRF behaviour is unchanged
(fields absent → same rows as today); cover with a persist test.

### Phase 3 — route `POST /api/tournaments/swt-import`

Near copy of `src/app/api/tournaments/swi-import/route.ts`, via `route()`:
- `requireAuth` + `canManageTournaments`; multipart `file`, `ratedFide`, `ratedNational`,
  `fallbackName`, `typeOverride`.
- New `src/lib/validations/swt-import.ts`: options schema (reuse `trfImportSchema` shape)
  and `SWT_MAX_FILE_BYTES = 2 MiB` (2000 players ≈ 1.9 MB by the size formula).
- Read with `new Uint8Array(await file.arrayBuffer())` — never `file.text()`.
- 400 `apiError.missingFile` / `invalidOptions`, 413 `fileTooLarge`, 400 new
  `apiError.invalidSwtFile` with `details` (the parse error code + message).
- `persistTrfImportInput(input, { createdById })` → 201 `{ id, publicSlug, warnings }`.
  No `externalSource`, as in `trf-import` / `swi-import` (an upload is not a synced
  source; `externalSource` would also stamp `lastSyncedAt`).
- Registries: `src/lib/mcp/api-catalog.ts` row (Phase 5); add the route to
  `SINK_DELEGATING_ROUTES` in `src/app/api/tournaments/__tests__/import-status-sync.test.ts`
  (add the missing `swi-import` too). No `scope.ts` entry (not destructive).
- Route test under `src/app/api/tournaments/swt-import/__tests__/`.

### Phase 4 — UI dialog

- `src/components/tournament/swt-import-dialog.tsx`, modelled on `swi-import-dialog.tsx`
  (`FormData`, `apiFetch(..., { rawBody, errorBody: "lenient" })`, sonner toast,
  `router.push`), `accept=".swt"`. Rendered in
  `src/app/(dashboard)/tournaments/page.tsx:119-124` beside the other four dialogs.
- i18n: namespace `swtImport` (same keys as `swiImport`) + `apiError.invalidSwtFile`,
  authored in `de` + `en`, propagated to all 31 `messages/*.json` (parity test).
- Sweep adjacent surfaces: the help article on imports in `src/app/help/content.ts`
  (de/en ~1501/3485 and the SwissChess mentions ~1102/3086) gets one sentence that
  SwissChess `.SWT` files import directly; propagate to the locale content files.
- Component QA per `src/components/CLAUDE.md` (matrix / axe / snapshot as the SWI dialog has).

### Phase 5 — MCP

Extend `import_tournament_file` (no new tool, so tool counts and the 31 help-page counts
stay unchanged). In `src/lib/mcp/tools/tournaments.ts`:
- `IMPORT_ENDPOINT.swt = { path: "/api/tournaments/swt-import", contentType:
  "application/octet-stream", filename: "tournament.swt" }`.
- `format: z.enum(["trf", "swi", "swt"])`, description: `trf = FIDE TRF16 text; swi =
  portal64godwz SWI-XML; swt = SwissChess .SWT binary (contentBase64 only)`.
- Handler: `format: "swt"` with text `content` → `errorResult(..., { code:
  "invalidArguments" })` (UTF-8 text would corrupt the binary).
- `rest[]` gets the new route; tool description rewritten (≤ 400 chars): TRF16,
  SWI-XML, SwissChess `.SWT`; ≤ 1 MB for trf/swi, ≤ 2 MB for swt; drop "Swiss-Manager".

In `src/lib/mcp/api-catalog.ts`:
- New row `POST /api/tournaments/swt-import` (`tier: "write"`, `body: "multipart"`,
  `bodyHint: IMPORT_FORM_HINT`, `curated: ["import_tournament_file"]`).
- Fix line 298: "portal64godwz SWI-XML file" (not "Swiss-Manager .swi/.swt").
- Fix line 292: import-url takes a TRF16 file from an allowlisted URL.

Docs / tests:
- `src/lib/mcp/__tests__/tools/tournaments.test.ts`: swt base64 upload dispatches a
  multipart call to the new route; swt + `content` is refused.
- `npx tsx scripts/mcp-tool-table.ts --write` → `docs/mcp-endpoint.md`; also correct the
  stale hand-written numbers there (profile counts 85/147/178 → 88/150/181, the
  "219 method/path pairs" line +1).

### Phase 6 — fixtures and tests

- **Pseudonymized binaries**: add a mode to `scripts/decode-swt.ts` that writes a scrubbed
  `.SWT` per source: same size and layout; in every player record and in the header only
  the *known* fields are kept (names / clubs / ids replaced through the existing
  `Pseudonymizer`, arbiter and place replaced), **every other byte zeroed** (unknown
  offsets may hold addresses or phone numbers). The existing `sensitiveTokens` /
  `privacyHits` check runs over the binary output and fails on a hit.
- Output: `src/lib/parsers/swt/__tests__/fixtures/real/swisschess/` — a small set (the 5
  Swiss files + 3 WAM groups), `expectations.json` (players, rounds, type, status, per-
  player scores, byes, forfeits, withdrawals — cross-checked against
  `e2e/fixtures/altbach-2026/expectations.json`) and `README.md` (producer, SwissChess
  version, source = the arbiter's own files, date, the scrubbing rule).
- `src/lib/parsers/swt/__tests__/real-fixtures-smoke.test.ts`: one parametrized test per
  file through `parseSwt` (reads Buffers; do not reuse the utf-8 `parsers` smoke test).
- `fixtures/crafted/` built in-test from a `craft()` helper (lift it from
  `scripts/__tests__/decode-swt.test.ts`): open round, half-point / zero-point bye, double
  forfeit, draw by forfeit, cp1252 name (`Š`, `€`), truncated file, size mismatch,
  `roundsPaired > rounds`, bad colour code, opponent mismatch, 0 entries.
- Cross-check where possible: the decoded standings of a real fixture equal the scores in
  the Altbach expectations.
- Update `CODEMAP.md` (`parsers/` line), `src/lib/CLAUDE.md` if it lists parsers, and the
  header comment of `scripts/decode-swt.ts`.

## Known limits (stated in the fixture README and the dialog description)

- Layout verified against one arbiter's 28 files from one SwissChess version; other
  versions are rejected by the size check rather than mis-read.
- Open-round byte codes are inferred (result bytes 0), not seen in a real file.
- Tiebreak settings, scoring system and team data are not read; the import gets the
  default tiebreaks of `persistTrfImportInput`.

## Verification

1. `npx vitest run src/lib/parsers/swt scripts src/lib/ingest src/lib/mcp
   src/app/api/tournaments src/i18n src/app/help` then `npm test`, `npm run lint`,
   `npm run build`.
2. End to end against a throwaway DB (per-worktree recipe): `npm run dev`, import a
   pseudonymized Swiss fixture and a WAM group through the dialog; check players (club,
   DSB id, withdrawn inactive), rounds, results, byes, standings versus
   `expectations.json`, tournament status COMPLETED. Import a crafted open-round file:
   status IN_PROGRESS, last round paired, results enterable, next round generates.
3. MCP: call `import_tournament_file` with `format: "swt"` + `contentBase64` → 201 with
   `id` / `publicSlug`; with `content` → `invalidArguments`.
4. Wrong file (a `.trf` renamed `.swt`, a truncated file) → 400 `invalidSwtFile` with a
   readable reason; 3 MB file → 413.
5. Add an api-project Playwright case in `e2e/` for the route (upload → GET standings).

## Update an existing tournament from its file (overwrite)

Plan: `docs/plans/jonas-swt-overwrite-remarks-age-class.md`, Phase A. An
arbiter who runs the tournament in SwissChess uploads the `.SWT` after each
pairing or result entry; the tournament here becomes the file's mirror.

- **Route** `POST /api/tournaments/[id]/swt-import` (multipart `file`,
  `requireTournamentAccess` + `requireConfigPermission`, destructive for API
  tokens). `?preview=1` writes nothing and answers `{ report, confirmations,
  warnings }`; a file with nothing new answers `{ unchanged: true }` and writes
  nothing. Types: SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM, single stage, of the
  type its stage pairs; not a tournament a feed keeps in sync.
- **Planner** `src/lib/ingest/overwrite-plan.ts` (pure): one-to-one matching,
  strongest key first — FIDE id → PKZ → ZPS-member → name + birth date → name
  unique among the rows still open; a conflicting stronger key (or birth date)
  means two people. A name several rows share is told apart by certain
  evidence first (`resolveSameName`), each step accepting only an assignment
  unique in both directions: (a) club, national and international rating,
  sex and federation agree with one candidate only (`nameFields`); (b) the
  same games — colour, opponent through the rows already matched, result (a
  result entered since counts as the same game) — in every round both sides
  have, at least one, or games that rule every other row of the name out
  while an opponent is not recognised yet (renamed in the same upload)
  (`nameGames`); (c) the rows here are interchangeable —
  as many as in the file, identical in every owned field but the starting
  rank and in their games, none with an account, registration or check-in
  (`carriesAttachedData`) — and are paired in starting-rank order
  (`nameOrder`). Fields and games pointing to different rows refuse. Two
  candidates for one row left after that, or one id twice on a side, refuse
  the upload (`SWT_OVERWRITE_AMBIGUOUS`) naming the rows; nothing is guessed.
  A row here and a row of the file that no key matched but that played the
  same games (`sameGames`), uniquely in both directions, with no id conflict
  and compatible birth dates are one player renamed (a corrected name, a
  tandem's new pair name; `matchRenamesByGames`): kept (`games`), the name
  changed in place, the id (public link, account link) kept. The report lists
  the players recognised this way with the evidence. Teams: name, then short
  name, then members. The report: kept / added / removed / withdrawn /
  reinstated players, possible renames (a similar name without shared games:
  shown, never applied), changed owned fields, rounds added / removed
  / changed, status and planned rounds.
- **Refusals** (class ii, `src/lib/ingest/overwrite-explain.ts`):
  `SWT_OVERWRITE_AMBIGUOUS`, `SWT_OVERWRITE_KIND_MISMATCH` (individual vs
  team, Swiss vs round robin unless already a mirror, board count),
  `SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT` (type, several stages, converted,
  feed-synced), `SWT_OVERWRITE_EMPTY`. **Confirmations** (class i, accepted
  once each): `SWT_OVERWRITE` (first update of a tournament not created from
  the file), `SWT_OVERWRITE_COMPLETED`, `SWT_OVERWRITE_OTHER_TOURNAMENT` (fewer
  than half of the players recognised), `SWT_OVERWRITE_FILE_BEHIND` (fewer
  rounds or results than here), `SWT_OVERWRITE_REMOVES_LINKED` (removed players
  with an account, registration or check-in).
- **Sink** `src/lib/ingest/overwrite.ts`: a `BEFORE_SWT_OVERWRITE` backup
  first (route), then one transaction in the lock order of a restore
  (`lockTournamentWide` with stages and teams, re-run when a round appeared),
  the plan made again from the locked rows (a change meanwhile is refused or
  asked again; nothing written), then: every round deleted and written from
  the file, matched players updated in `OWNED_PLAYER_FIELDS` only (account
  link, claim code, e-mail, consent, check-in, title stay), removed players
  deleted, added ones created, teams and rosters likewise, the implicit
  stage's rounds / status / slots, the Tournament row's `rounds`, `status`,
  `externalSource = MANUAL_UPLOAD`, `sourceContentHash` (sha256 of the bytes),
  `lastSyncedAt`; `externalRef` stays null, so the feed sync never looks it up.
  Settings, tiebreaks, visibility, event and collaborators are never touched.
  The rows of the file's rounds and rosters come from the pure builders of
  `overwrite-rows.ts` (`individualRoundRows`, `teamRosterRows`,
  `teamRoundRows`): a player or team of the file without a row here throws
  `SwtOverwriteMappingError` (round, match, board, pairing number) inside the
  transaction, so nothing is written and the route answers a 500 through
  `route()` — never a dropped game or a game turned into a bye.
  Audit: `TOURNAMENT_RESTORED` with `meta.source = "SWT_OVERWRITE"` (no enum
  value of its own without a migration) and `BLOCK_OVERRIDDEN` per confirmation.
- **Create route** stamps `MANUAL_UPLOAD` + the file hash too, so a tournament
  created from the file is a mirror from the start (no `SWT_OVERWRITE`
  question on its first update).
- **Explained refusals of the decoder** (`src/lib/parsers/swt/explain.ts`):
  every `SwtParseError` code maps to a reason (with round, board, the players
  and teams as the file names them — `SwtParseError.context`), the file
  expected and what to do; both routes answer `{ error, code, reason, where?,
  expected, whatToDo, details }`. Both dialogs carry the "Which file?" help.
- **UI**: `swt-overwrite-dialog.tsx` (+ `-api.ts`, `-logic.ts`,
  `-report.tsx`, `swt-refusal.tsx`, `swt-file-help.tsx`) on the tournament
  overview; `swt-mirror-bar.tsx` above the pairing views of a mirror, with
  the time of the last update. **MCP**: `update_tournament_from_swt`
  (destructive); `import_tournament_file` takes team type overrides for .SWT.
- **Late entries after round 1** (`renumberOpponentsByBoard`, `rounds.ts`):
  when SwissChess re-sorts the starting list after a round was paired, the
  cards of the rounds paired before keep the old opponent numbers; those
  games are read by board instead (warning `OPPONENTS_RENUMBERED`). See
  `LAYOUT.md`, "Opponent numbers after a re-sort of the starting list".
- **Tests**: `overwrite-plan.test.ts` (one test per corner case),
  `overwrite-sequence.test.ts` (seeded upload sequences against the planner),
  `overwrite.integration.test.ts` (real DB: the oracle overwrite(file) ==
  create(file) apart from ids over generated sequences, refused / failed /
  unconfirmed steps leave every row unchanged, two overwrites at once),
  the route's unit and integration tests, `e2e/tests/api/swt-overwrite.spec.ts`.
