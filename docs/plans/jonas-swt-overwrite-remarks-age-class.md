# Jonas' three requests: SWT overwrite, player remarks, age-class column

## Context

Arbiter Jonas asked (10 Dec 2026) for three things:

1. **SWT overwrite (vital for BW Blitz, Sat 19 Dec 2026)**: pairing stays in SwissChess (Elo rating); OpenPairing mirrors it. He must be able to upload the current `.SWT` into the *running* tournament again and again.
2. **Two remark columns** under Players: one public, one for tournament staff only.
3. **Optional age-class column** under Players, derived automatically from a freely chosen set of classes (e.g. only U18, U12) and a cutoff date (Stichtag).

Decisions taken with the user: overwrite covers individual **and** team files; OpenPairing is a **pure mirror** that keeps links (players matched across uploads, settings untouched); age classes are a **dedicated setting**, the Categories tab stays as is; the public remark shows on the public player list / player page / start-list reports; the staff remark is for owner, collaborators and admins only (not READ_ONLY foreign arbiters, not players).

Today: every SWT import creates a new tournament (`api/tournaments/swt-import/route.ts`). The only in-place path, `refreshTrfImportInput` (`src/lib/ingest/persist.ts:191`), is cron / super-admin only, individual only, recreates all players with new ids, and resets visibility, `eventId` and settings to defaults. It is **not** reused and not changed here.

## Process

- Two worktrees / branches: **A `swt-overwrite`** (first, must be merged before 19 Dec) and **B `player-remarks-age-class`** (parallel, rebased on A before merge; `messages/*.json` will conflict).
- Commit this plan as `docs/plans/jonas-swt-overwrite-remarks-age-class.md` in branch A.
- Fable plans → Opus agents implement (one per phase, own worktree, per-worktree throwaway DB as in the `project-alex-requests` memory) → Fable reviews each branch diff → Opus fixes every finding with TDD (failing test committed first, then the fix).
- Code, comments, commits in English. i18n: author `de` + `en`, propagate with `scripts/i18n/backfill_missing.py`, check with `scripts/i18n/validate.mjs`.

## Phase A: overwrite a running tournament from an `.SWT` file

No Prisma migration.

### A1. Decoder hardening (do first, it decides whether Saturday works)
- **Late entry**: `5. MJOT 2023 Blitzschach.SWT` is refused with `OPPONENT_MISMATCH` (`src/lib/export/__tests__/swt-export-originals.test.ts:61`): a late entry after round 3, SwissChess did not renumber opponents. Study it with `scripts/decode-swt.ts` together with the `Spilemesse 2027/Messe Blitz.R00–R04` series (15 → 17 entries) under `docs/tournaments/Schachturniere/`, fix `src/lib/parsers/swt/rounds.ts` / `decode.ts`, record the finding in `LAYOUT.md`, add a pseudonymized or crafted fixture (`__tests__/fixtures/crafted/`, `craft.ts`).
- **No paired round yet**: a file with players and zero paired rounds must be accepted by the overwrite (player list before round 1). Check what `parseSwt` returns today (`NO_ROUNDS`) and allow it for the overwrite path only.
- Extend the opt-in originals test to walk `*.Rnn` files as upload sequences.

### Principles of the overwrite (user requirement: no headaches, explained failures)
1. **All or nothing.** A file is either applied completely or the tournament stays exactly as it was. No partial state, ever.
2. **Never guess.** When a player or team cannot be mapped with certainty, the upload is refused and names the rows concerned; it does not pick one.
3. **Show before write.** Every upload is first planned (`?preview=1`, no write) and the arbiter sees the change report: players kept / added / removed / withdrawn / reinstated / renamed, rounds added / changed, results changed. The same report is returned after the write and stored in the audit entry.
4. **Every refusal explains itself**: what was found, where (round, board, player / team name as in the file), what the file is expected to look like, and what to do. Same shape for parse errors and for mapping problems.
5. **Undo exists.** The safety backup taken before each overwrite restores the previous state through the existing restore UI; the success toast links to it.
6. **Oracle for tests**: after `overwrite(file)`, players, rounds, pairings, results and standings equal those of a fresh `create(file)` (ids aside), and every matched player kept its id.

### A2. Planner: matching and the change report (pure, new `src/lib/ingest/overwrite-plan.ts`)
`planSwtOverwrite(current, incoming)` → `{ ok: true, report, playerMap, teamMap } | { ok: false, refusals[] }`. No DB access; the route's preview and the write both call it (the write re-plans inside the lock).
- **Player matching**, one-to-one, strongest key first: FIDE id → `pkz` → `nationalId` → normalized name + birth date → normalized name when unique on both sides. Normalisation from `isSamePerson` (`src/lib/event/moved-out.ts`). A weaker key never overrides a conflict on a stronger one (same name but different FIDE id = different people). A name several open rows share is resolved with certain evidence before it refuses, each step unique in both directions: (a) club, ratings, sex, federation; (b) the same game history (a result entered since counts as the same game), or games that rule every other row of the name out while an opponent is not yet recognised; (c) rows here interchangeable (identical owned fields but the starting rank, identical games, nothing attached), as many as in the file → paired in starting-rank order. Match keys `nameFields` / `nameGames` / `nameOrder`, listed in the report.
- **Team matching**: normalized name, then short name; members matched as players.
- **Report rows**: `kept` (with the changed fields: name, rating, club, starting rank), `added`, `removed`, `withdrawn`, `reinstated`, `possibleRename` (one removed + one added with a similar name and no id on either side: shown as a warning with both names, applied as remove + add unless ids match); one removed + one added with the same games (unique in both directions, no id conflict, birth dates compatible) are one player renamed: kept (`matchedBy: "games"`), the name changed in place, the id kept, per round `added` / `removed` / `resultsChanged` / `pairingsChanged`.

### A2a. Corner cases (each one is a named test)
Applied, shown in the report:
- Late entry appended at the end; late entry that renumbers everyone (ids keep players stable, pairing numbers follow the file).
- Player deleted in SwissChess before round 1 → removed here. Player withdrawn (keeps games) → `active: false`, row and id kept. Withdrawn then reinstated.
- Name typo fixed, rating / club / title changed, an id added later (match falls back to name + birth date, then the id is stored).
- Father and son with the same name: told apart by id or birth date.
- Earlier round's result corrected; open round without results; all bye kinds; forfeits; the same pairing with colours swapped.
- File with no paired round (player list only); number of planned rounds raised or lowered.
- Same file uploaded twice → "no change", nothing written.
- Players added by hand in OpenPairing that are not in the file → listed as "will be removed" (the mirror follows the file).
- Team: team added / removed / renamed, player moved to another team, lineup changed between rounds, board lost by forfeit.

Refused with an explained reason (nothing written):
- Any decoder refusal (`SwtParseError`, 18 codes, `src/lib/parsers/swt/types.ts`) — not a SwissChess file, wrong size, inconsistent round cards, and so on.
- `SWT_OVERWRITE_AMBIGUOUS`: two rows of the file match one player here or the reverse (duplicate id in the file, two same-named players without id or birth date). Names both rows and says which field to complete in SwissChess.
- `SWT_OVERWRITE_KIND_MISMATCH`: individual file into a team tournament or the reverse; Swiss file into a round robin or the reverse; team file with another board count.
- `SWT_OVERWRITE_UNSUPPORTED_TOURNAMENT`: WAM, knockout types, a tournament with more than one stage, a tournament converted to another type here.
- `SWT_OVERWRITE_EMPTY`: file without players while the tournament has players.
- `SWT_OVERWRITE_BUSY`: another upload or a round generation holds the tournament (lock wait exceeded) → "try again", nothing written.

Needs an explicit confirmation (class i block, counts in the message):
- `SWT_OVERWRITE` first overwrite of a tournament that is not yet a mirror.
- `SWT_OVERWRITE_OTHER_TOURNAMENT`: fewer than half of the players here are found in the file and rounds exist — probably the wrong file.
- `SWT_OVERWRITE_FILE_BEHIND`: the file has fewer paired rounds, or fewer entered results in the same round, than the tournament — probably an older save.
- `SWT_OVERWRITE_REMOVES_LINKED`: a player to be removed has a user account link, a registration or a check-in.
- `SWT_OVERWRITE_COMPLETED`: the tournament is completed / archived here.

### A2b. Explained refusals
- New `src/lib/parsers/swt/explain.ts`: maps every `SwtParseError` code to an i18n message with parameters (round, board, pairing number, player name from the file where the decoder knows it) and an "expected" sentence. A test fails when a code has no explanation (exhaustive over the code union). The **create** dialog uses it too (today it shows only `invalidSwtFile`).
- Response shape for all refusals: `{ error, code, reason, where?, expected, whatToDo, details }`; mapping refusals go through the blocks machinery (`src/lib/blocks/`), parse refusals are a 400 with the same fields.
- "Expected file" help, shown in both SWT dialogs (collapsed) and in the help page: the `.SWT` main file as SwissChess saves it (not `.SWK`; `.Rnn` round backups work if renamed), saved after pairing or after entering results; SwissChess 8 layout; the same tournament as before; individual Swiss / round robin or team Swiss / team round robin; up to 2 MiB; players should carry FIDE id or DSB number (PKZ) or birth date so they can be recognised again.

### A3. Sink (new `src/lib/ingest/overwrite.ts`)
`overwriteFromTrfImportInput(tournamentId, input, ctx)` and `overwriteFromTeamImportInput(...)`, one transaction each:
- `rerunOnRoundSetChange` + `lockTournamentWide(tx, id, { players: { mode: "delete" }, stagesAndTeams: true })` + `TOURNAMENT_WRITE_TX` (same as `restoreTournamentFromBackup`, `src/lib/backup-restore.ts:86`).
- **Players**: matched → `update` in place with the file-owned fields only (`importPlayerData`, `persist.ts:39`: name, ratings, ids, club, sex, birth date, starting rank, active). Untouched: `id`, `userId`, `claimCode`, `email`, consent fields, remarks (phase B), check-in. Unmatched incoming → create (`newRowId`, `createManyInChunks`). Unmatched existing → delete. If starting rank has a unique constraint, write ranks in two passes.
- **Rounds / pairings** (and team matches / boards): delete all, recreate batched; reuse `writePlannedRows`, `calculateTeamMatchScore`, `importedTeamRoundStatus` from `persist-team.ts`. Individual writes must be batched too (the row-by-row loop of `persistTrfImportInput` is too slow for repeated use).
- **Teams**: matched updated in place, members rewritten.
- **Tournament row**: only `rounds`, `externalSource = MANUAL_UPLOAD`, `sourceContentHash` (sha256 of the file bytes; extend `src/lib/ingest/hash.ts`), `lastSyncedAt`. Name, visibility, `eventId`, descriptions, kiosk, categories, tiebreaks, prizes, collaborators stay. Verify the feed-sync cron ignores `MANUAL_UPLOAD` rows.
- After commit: `syncTournamentStatus`, `healStagesAfterRestore` / `ensureImplicitStage` so new rounds carry the stage.
- Audit entry `TOURNAMENT_SWT_OVERWRITTEN` (not public) inside the transaction with counts (players kept / added / removed, rounds).
- Every player and team reference of the file must resolve: the rows come from pure builders (`overwrite-rows.ts`) that throw `SwtOverwriteMappingError` naming round, board and pairing number, so the transaction writes nothing and the route answers a 5xx (no skipped pairing, no game turned into a bye).
- Known and accepted for a mirror: round and pairing ids change, so result submissions / disputes of the old rounds go.

### A4. Route `POST /api/tournaments/[id]/swt-import` (use the `add-api-route` skill)
- `route()`, `authed(await requireTournamentAccess(id))` + `requireConfigPermission`, multipart `file`, `swtImportSchema` limits (2 MiB).
- Parse failure → 400 `invalidSwtFile` with details (as the create route).
- `?preview=1` → 200 `{ report, blocks, warnings }` from the planner, nothing written, no backup. Without it the route plans again and writes.
- Unchanged hash → 200 `{ unchanged: true }`, nothing written.
- Blocks (`src/lib/blocks/definitions.ts`) as listed in A2a: the refusals are class ii with the workaround `importAsNewTournament` where it helps; the confirmations are class i, acknowledged via `?ack=`, `BLOCK_OVERRIDDEN` logged. `SWT_OVERWRITE` is required only while the tournament is not yet a mirror (`externalSource !== MANUAL_UPLOAD`), so a normal repeat upload on the day is: choose file → read the report → confirm.
- `createRestoreSafetyBackup` before every overwrite (no backup → no overwrite); reuse the existing trigger if the trigger is a Prisma enum. Old safety backups of the same day are kept (purge follows the existing policy).
- Response `{ id, report, warnings, backupId }`.
- Types: SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM. Excluded with reason: WAM (one file per group, no single-file mapping), KNOCKOUT / KNOCKOUT_TEAM (SwissChess KO is not decoded).
- The SWT **create** route also stamps `MANUAL_UPLOAD` + hash, so a tournament created from the file is a mirror from the start.

### A5. UI
- `src/components/tournament/swt-overwrite-dialog.tsx` + `swt-overwrite-api.ts` + `swt-overwrite-logic.ts` (`apiFetch`, `useBlockedAction` / `BlockedActionDialog`). Steps: choose file → preview request → the change report (counts first, names expandable; removed and possible-rename rows highlighted) or the explained refusal (reason, where, expected, what to do) → confirm → result with a link to the safety backup. "No change" message for `unchanged`.
- Button "Update from SwissChess (.SWT)" on the tournament page next to restore / backup, and in the round toolbar of all three pairing views when the tournament is a mirror, with "last updated HH:MM". Hidden for READ_ONLY and unsupported types.
- Sweep: the existing create dialog (`swt-import-dialog.tsx:47`) offers only SWISS / ROUND_ROBIN as type override; add the team types the API already accepts.

### A6. MCP
`import_tournament_file` (`src/lib/mcp/tools/tournaments.ts:471`): optional `tournamentId` for `format: "swt"` → the new route; widen `typeOverride`; catalogue row in `api-catalog.ts`; `npx tsx scripts/mcp-tool-table.ts --write`.

### A7. Tests
- Unit: one named test per corner case of A2a against the planner (files built with `craft.ts`); decoder fixes; `explain.ts` exhaustive over the error codes.
- Generated sequences: a seeded generator mutates a crafted tournament step by step (add / delete / withdraw / reinstate / rename player, add round, enter and correct results, team equivalents) and uploads each step; after every step the oracle of principle 6 must hold and a refused step must leave the DB byte-identical (snapshot compare).
- Real series: the `*.R00…Rnn` + `.SWT` sets under `docs/tournaments/` replayed as upload sequences (opt-in test, as the existing originals test).
- Real-DB: overwrite keeps player ids / `userId` / `eventId` / visibility / tiebreaks / check-ins of kept players; failure injected mid-transaction leaves everything unchanged; lock order (pattern of `persist-lock-order.test.ts`); overwrite racing a second overwrite.
- Route: guards, preview writes nothing, each block and refusal with its message fields, unchanged hash, safety backup failure stops the overwrite.
- Component: the dialog renders report and refusal (matrix + axe per `src/components/CLAUDE.md`). e2e `api` project: create from a round-1 file, overwrite with round-2 and round-3 files, public standings follow, public player URL of round 1 still resolves. Docs: `docs/plans/swt-import.md` gets an "overwrite" section.

## Phase B: remarks and age class

### Migration (one, `add_player_remarks`)
`Player.publicRemark String?`, `Player.staffRemark String?`. Impact: all rows survive, new columns NULL, no backfill; `ACCESS EXCLUSIVE` for a metadata-only `ADD COLUMN` (milliseconds); rollback = drop the two columns. Age classes need **no** migration: reuse `Tournament.ageGroups` (already free text "U18,U12", copied and backed up) and the so far unused `Tournament.cutoffDate`.

### B1. Remarks
Thread the two columns (max 500 chars) through:
- `playerFormSchema` (`src/lib/validations/player.ts`) → POST / PUT / bulk / MCP follow; `PLAYER_AUDIT_FIELDS` (`players/[playerId]/route.ts:63`); `player-form.tsx` (two fields, `reset` list); `Player` type, column keys, `player-table-detail-columns.tsx` (both hidden by default, `staffRemark` not built when `readOnly`), `player-search.ts`, `csv-parser.ts` mappable fields.
- **Staff-only enforcement** (each with a test): strip `staffRemark` for `access === "READ_ONLY"` in `GET /players` (`route.ts:31`) and `GET /api/tournaments/[id]` (`route.ts:104`); strip in the dashboard players page payload (`players/page.tsx:115`) and fix the existing leak there of `email` / `registeredBy` / `claimCode` to READ_ONLY arbiters with one shared helper; add `staffRemark` to the public audit redaction (`src/lib/audit/registry.ts`, `redact.ts`); never selected on public surfaces (extend `bundle-pii.test.ts`).
- **Public remark**: public players page (column only when any player has one), public player page, `PublicPlayerRow` + select in `src/lib/export/public-json.ts`, `PLAYER_LIST_COLUMNS` (`src/lib/reports/column-defaults.ts`) + `starting-rank-report.tsx` / `alphabetical-report.tsx` `resolveValue` + Excel (`excel-reports.ts` include, `excel.ts`) keeping `excel-html-parity.test.tsx` green.
- Field policies: `PLAYER_BACKUP_FIELDS` carry both; `copy-fields.ts` blank both in test copies (update the pinned blank list); `COPIED_PLAYER_FIELDS` (`player-move.ts`) and split carry both; plain copy does not; `anonymizedPlayerFields` (`profile/erasure.ts`) clears both. SWT overwrite keeps both by construction (A3).

### B2. Age class
- Pure `src/lib/category/age-class.ts`: `parseAgeClasses("U18,U12") → [12, 18]` (non-`U<n>` tokens ignored), `ageClassFor(birthDate, classes, cutoff)` → the youngest class the player fits, else none. Rule: in U-n iff `birthDate >= cutoff − n years`, UTC only (year-only birth dates are stored as 1 Jan and must count for their year). Default cutoff: 1 Jan of the tournament's `dateFrom` year. **To confirm with Jonas**: this gives U18 in 2026 = born 2008 or later, while the Categories presets (`category-config.tsx:72`) store 2009; the plan does not change the presets.
- Setting: in `form/general-rounds-section.tsx` replace the plain `ageGroups` input by a chip picker (U8…U25 + free entry, still stored as the same string) and add a `cutoffDate` date field; add `cutoffDate` to `validations/tournament.ts` and the tournament data mappers. Existing consumers of `ageGroups` (group filter, DWZ `<ageClass>`) keep working.
- Column `ageClass` in the player table (computed client-side from `birthDate`, sortable, hidden by default, shown by default when classes are configured; "–" without birth date), same optional column in the start-list reports + Excel. All seven types share `PlayerTable`, so all are covered.
- Persist the player table's column visibility per tournament in `localStorage` (`use-player-actions.ts:66`), otherwise an optional column resets on every reload.
- Sweep: players page category select lacks `genderFilter` (`players/page.tsx:56`) — add it.

### B3. Tests
Unit: `age-class.ts` (cutoff edges, 1 Jan birth dates, unordered / duplicate classes), field-policy pins, redaction. Route: READ_ONLY never receives `staffRemark`. Component: column keys pin, DOM pin unchanged for default columns, read-only table. i18n parity. e2e `ui`: set remarks, public page shows only the public one; configure U18 / U12 + cutoff, column shows classes.

## Verification
- Per branch: `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e:api`, targeted `ui` specs (raw Playwright on a free port, see the worktree-ports memory).
- Phase A by hand: `npm run dev`, create a tournament from a real round-1 `.SWT`, publish it, attach to an event, then upload later rounds of the same event (`Messe Blitz.R01…R04` renamed) → standings / pairings follow, visibility + event stay, player links survive, a late entrant appears, a safety backup exists, an unchanged file reports "no change". Repeat with a team file. Time each upload (target: a few seconds for 200 players).
- Phase B by hand: as owner, as a foreign arbiter (READ_ONLY) and logged out — the staff remark is visible to the owner only, including in the public activity log.

## Out of scope / to flag
- `refreshTrfImportInput` resetting visibility / event on feed sync (existing bug, separate fix).
- `docs/tournaments/` is tracked in git with real names of children, contradicting `LAYOUT.md:10`; needs a decision by the user.
- Detecting results entered in OpenPairing between uploads (not needed for a pure mirror).
