# SwissChess `.SWT`: team tournament import + `.SWT` export

## Context

The `.SWT` importer on master reads individual Swiss / round-robin files only. A team
championship (`docs/tournaments/WVMM U10  2026.SWT`, untracked, real names) is refused
with `SIZE_MISMATCH`, because a team file carries a second block of team cards and team
records the size formula does not know. There is also no way back: OpenPairing cannot
write a `.SWT`.

Goal:
1. Import SwissChess team tournaments (`SWISS_TEAM`, `RR_TEAM`).
2. Export a tournament as `.SWT` (individual and team) — for handing in to the federation
   **and** for continuing the event in SwissChess.

Decisions taken with the user:
- Export must serve both uses → keep SwissChess's undecoded bytes (template), not zeros.
- Verification: automated round-trip here; the user tests in real SwissChess. The export
  ships labelled **experimental** until confirmed.
- Export scope: SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM; WAM one file per group;
  knockout types refused with an explanation.
- No further sample files: the team layout rests on the one WVMM file; cases it does not
  show are inferred, symmetric between importer and exporter, and flagged with a warning.

## What the team file shows (decoded read-only, to be pinned by the implementer)

`WVMM U10`: 87 players, 18 teams, 7 rounds, Swiss, finished. Size =
`13384 + N·R·19 + T·R·19 + N·655 + T·655`; block order: player cards, team cards, player
records, team records.
- Header: u16 @1328 players, @1330 / @1332 teams (0 in individual files — verify);
  @586 looks like boards per team (4). Round-robin flag @596 as before.
- Player record: u16 @201 team number, @203 / @205 board rank in the team, @209 running
  number. Team record: name @0, u16 @201 team number, @207 index of its first player,
  @213 player count.
- Player card (team file): colour @8 (1 / 3, 0 = did not play), opponent u16 @9, result
  @11 = 15 win / 10 draw / 5 loss (individual files: 3 / 2 / 1), match table @13, board
  @18.
- Team card: colour @8 (home / away), opponent u16 @9 = 1000 + team number, table @13,
  result @11 always 0 → the match score comes from the boards.
- Not observable: team bye (18 teams), forfeited board / match, open team round, team
  round robin. Records also hold what look like cached totals (@262–270, @292–304).

## Workflow

- New git worktree `swt-team-export` from master; never edit the main checkout. The real
  WVMM file stays untracked and is only read (absolute path); it is never committed.
- Implementation by Opus agents per phase, review in Fable; code / commits / comments in
  English. First commit: this plan as `docs/plans/swt-team-and-export.md`.
- No Prisma migration: a team's club stays on its players (`Player.club`); `Team` has no
  club column.

## Phase 1 — decode team files (`src/lib/parsers/swt/`)

- `decode.ts`: read the team count from the header; `expectedSize(entries, rounds, teams)`;
  decode team cards and team records (`SwtTeam { number, name, firstPlayer, playerCount,
  cards }`), player → team / board rank; document every pinned offset in the layout
  comment. `SwtFile.kind: "individual" | "team"`.
- `rounds.ts`: a team variant `extractTeamRounds`: matches from the team cards (both cards
  must agree on opponent, table, opposite colour), boards from the player cards (result
  scale 15 / 10 / 5, mirrored; board number @18; both players on the two teams of that
  match). Typed `SwtParseError`s as today (new codes: `TEAM_MISMATCH`,
  `BOARD_OUTSIDE_MATCH`, `UNSUPPORTED_TEAM_ENCODING`).
- Inferred cases (flagged with warning `INFERRED_TEAM_ENCODING`, mirrored by the exporter):
  team bye = team card with colour set and opponent 0 / none; open round = result bytes 0;
  forfeit board = the individual files' forfeit colours 2 / 4. Anything else unknown →
  explained 400, never a guess.
- `parseSwt` returns a tagged union: `{ ok, kind: "individual", input: TrfImportInput } |
  { ok, kind: "team", input: TeamImportInput }`. `TeamImportInput`: tournament values
  (type `SWISS_TEAM` / `RR_TEAM`, `boardCount`, defaults for `pairingsAccordingTo` /
  `matchPointsForBye` with a warning that scoring is not read from the file), players,
  teams (name, starting rank, members in board order), rounds → matches → boards
  (explicit white / black, result, `whiteIsHome`), warnings, inferred status.
- `typeOverride` gains `SWISS_TEAM | RR_TEAM` (`types.ts`, `src/lib/validations/swt-import.ts`);
  an override across the individual / team line is refused.

## Phase 2 — team writer + route

- New `src/lib/ingest/persist-team.ts` → `persistTeamImportInput(input, ctx)`; same
  contract as `persistTrfImportInput`. Factor the tournament-create prelude of
  `src/lib/ingest/persist.ts` into a shared helper. Reuse:
  - `importPlayerData` (`persist.ts`), `newRowId` (`src/lib/row-id.ts`);
  - `writePlannedRows` + `plannedRound` (`src/lib/pairing/round-generation/plan.ts`) for
    team matches and boards;
  - `calculateTeamMatchScore` (`src/lib/pairing/team-score.ts`) → stored `homeScore` /
    `awayScore` (otherwise every match reads 0–0);
  - `teamRoundStatusAfterEntry` (`src/lib/results/round-status.ts`) for round status;
  - `getByeResult` / `buildManualByeBoards` for team byes;
  - `recommendedTiebreaksFor(type)` (`src/lib/tiebreak/types.ts`);
  - after commit: `healStagesAfterRestore` (`src/lib/backup.ts`, creates the stage and the
    team slots), `syncTournamentStatus`.
- `src/app/api/tournaments/swt-import/route.ts`: dispatch on `kind`; response unchanged.
- Sweep the "team files are rejected" statements: dialog description (`swtImport` in 31
  locales), help sentence (31 `content*.ts`), MCP tool description and catalogue row,
  fixture README, `docs/qa/swt-import.md`.

## Phase 3 — encoder + export (individual)

- `src/lib/parsers/swt/encode.ts`: promote the writers from `__tests__/craft.ts` and
  `scripts/decode-swt.ts` (`put`, `putU16`, cp1252 table, width-checked `writeText`);
  craft and the script import them. Non-cp1252 characters are folded (reuse
  `GERMAN_FOLD_PAIRS`, `src/lib/rating-lists/name-normalize`), over-long text truncated —
  both reported.
- **Templates** instead of zeroed unknown bytes: `src/lib/export/swt-templates/` holds a
  header template and a record template per kind (individual, team), cut from real files
  by a new mode of `scripts/decode-swt.ts`: every text slot emptied *including the stale
  tail after the NUL*, counts zeroed, everything else kept. The script lists every
  printable run left in a template and fails unless it is on an allowlist (font name,
  rating-class numbers); README states source and rule.
- `src/lib/export/swt-export.ts`, pure, modelled on `src/lib/export/trf-export.ts`:
  `buildSwtExport(tournament, players, rounds) → { bytes, notes }`. Mapping per the
  decoder: counts, RR flag, title / short title / place / arbiters / dates / time control
  (split at `" plus "`), player fields (`nationalId` → ZPS + member number, `pkz`,
  withdrawn mark, sex), cards (colours, forfeit colours, results, boards, `noGame`), the
  synthesised "spielfrei" entry for byes, open games as 0 / 0, absent as colour 0.
  Reuse `selectReportedPlayers`, `renumberStageRounds`, `trfExportableStages`,
  `utcDateParts`; export the `nationalId` split helpers from `dwz-export.ts`.
- **Cached fields**: pin the meaning of the numbering / total fields in the records
  (@201–222, @262–270, @292–304) by checking a formula against *all* real files; write
  what is proven, leave the template value otherwise, and list the unproven ones in the
  notes and the QA doc.
- `SwtExportNotSupportedError` for KNOCKOUT / KNOCKOUT_TEAM (no bracket layout known) and
  for stages that are not Swiss / round robin. WAM: `?group=<n>` exports one group as a
  round robin; without it a zip with one `.swt` per group (JSZip is already a dependency).
  Pipelines: `stageId` exactly like the TRF route.

## Phase 4 — export (team)

`buildSwtTeamExport`: team cards (opponent 1000 + n, table, home / away), player cards
with the 15 / 10 / 5 scale and board numbers, team records (first player, player count),
player → team links, header team counts and boards per team; byes / forfeits / open rounds
in the inferred encodings of Phase 1. Players sorted team by team in board order.

## Phase 5 — route, UI, MCP

- `GET /api/tournaments/[id]/export/swt` (copy of the TRF export route):
  `requireTournamentReadAccess`, `stageId`, `group`, `?check=1` → JSON notes (truncated /
  folded text, inferred encodings), `application/octet-stream`,
  `Content-Disposition … .swt` (`.zip` for all WAM groups). New `apiError.swtExport*` keys.
  Registries: `src/lib/mcp/api-catalog.ts`, `readEnabled` in
  `src/app/api/tournaments/[id]/__tests__/ownership-checks.test.ts`.
- UI: `SwtExportButton` beside the TRF / DWZ buttons on
  `src/app/(dashboard)/tournaments/[id]/page.tsx` (outside the read-only gate, as TRF),
  marked "experimental"; check notes shown before download. Keys `tournament.exportSwt*`,
  `arbiterHelp.overview.exportSwt` in all 31 bundles; help section `dwz-trf-export` in all
  31 `content*.ts`.
- MCP: new tool `export_swt` (`src/lib/mcp/tools/exports.ts`, lean / read, binary result).
  Counts become 89 / 151 / 182: update `exports.test.ts` name lists, regenerate
  `docs/mcp-endpoint.md` (`scripts/mcp-tool-table.ts --write`) + its hand-written counts,
  and the counts in all 31 help files (`mcp-section.test.tsx`). Update
  `import_tournament_file` text for team files.

## Phase 6 — fixtures and tests

- Scrubbed team fixture: extend `--scrub` to team files (team names replaced, unknown
  bytes zeroed, privacy token check incl. team names) →
  `src/lib/parsers/swt/__tests__/fixtures/real/swisschess/wvmm-u10.swt` + expectations
  (teams, rosters, match results, board points, team standings).
- Crafted team buffers (`craft.ts` team support): bye, forfeit board, short team, open
  round, RR flag, mismatching cards, unknown encoding.
- **Round trip** (the automated proof): for every real fixture and crafted case
  `parse → export → parse` gives the same players / teams / rounds / results; and
  DB-level: import → `export/swt` → import → same standings (API e2e).
- **Byte diff against originals** (opt-in, skipped when the files are absent): for each
  file in `docs/tournaments/`, `parse → export` and compare with the original bytes; the
  test prints the differing regions and fails on any difference outside a reviewed
  allowlist (e.g. category text, which the app does not store). This is the strongest
  check available without SwissChess.
- Unit tests for encode, persist-team (Proxy tx as `persist-player-columns.test.ts`),
  route tests, MCP tool tests, dialog / button tests; e2e api + ui specs for team import
  and export.
- `docs/qa/swt-export-swisschess.md`: the manual checklist for the user in real
  SwissChess (open file; lists and cross table match; pair the next round; enter a
  result; save; re-import here), per kind, with the list of unproven bytes.
- Update `CODEMAP.md`, `src/lib/parsers/swt` layout comment, fixture README.

## Known limits (stated in UI text, help and QA doc)

- Team layout from one file / one SwissChess version; team bye, forfeits, open team round
  and team round robin are inferred and flagged.
- Scoring system and tiebreak settings are neither read nor written (template defaults).
- Export is experimental until confirmed in SwissChess; knockout types are not exported.

## Verification

1. `npx vitest run src/lib/parsers/swt src/lib/export src/lib/ingest src/lib/mcp
   src/app/api src/i18n src/app/help src/components`, then `npm test`, `npm run lint`,
   `npx tsc --noEmit`, `npm run build`.
2. Byte-diff run against `docs/tournaments/*.SWT` (28 individual + WVMM): report reviewed.
3. Live, throwaway DB + dev server on a free port (not 3000 / 3100): import the scrubbed
   WVMM through the dialog → 18 teams, rosters, 7 rounds, team standings equal to the
   expectations; export it → re-import → same standings. Same loop for a Swiss, a round
   robin, a WAM (zip) and an in-progress tournament. MCP: `import_tournament_file`
   (team file) and `export_swt` over `/api/mcp`.
4. Hand the QA checklist and a few exported files to the user for the SwissChess test.
