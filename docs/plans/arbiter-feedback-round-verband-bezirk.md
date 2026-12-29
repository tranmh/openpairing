# Arbiter feedback round: 14 items (bugs + features)

## Context

An arbiter filed 14 items after running real tournaments (SVA-Masters Blitz, Vereinspokal, WAM/JPT/SSGT event). Each was investigated against the code. Verdicts:

| # | Item | Verdict |
|---|------|---------|
| 1 | Verband/Bezirk filter on public stats pages | **Missing feature** — DSB hierarchy (verbaende.csv + vereine.csv cols 1–2) already ships in every DWZ import ZIP but is parsed-and-dropped |
| 2 | Randomize starting rank | **Missing feature** — no RANDOM mode on the resort path |
| 3 | Rapid/Blitz Elo precedence for seeding | **Partially configurable, badly wired** — `fideRatingType` + `sortingDisplay` exist but defaults aren't derived from `timeControlType`; plus a real bug in update-ratings (see WS1) |
| 4 | JaVaFo setting not saved | **Real bugs (3)** — `pairingEngine` missing from copy/split/backup field lists; `Stage.config.pairingEngine` authored but never read; tournament-form save failures are silent |
| 5 | Categories delete-only, no edit | **UX gap** — backend PUT is full-replace, only the UI lacks editable rows |
| 6 | Wrong club shown (passive instead of active membership) | **Real bug** — merge picks club/nationalId from different rows; update-ratings re-stamps club from the wrong membership row; public DWZ search has no active preference |
| 7 | Move player between event tournaments | **Feature already exists** (`player-move.ts`, bulk action) — discoverability defect: button hidden entirely when tournaments aren't in the same Event |
| 8 | Manual DWZ override ignored in DWZ-Entwicklung | **Real bug** — late-entry freeze at insert + `syncAtStartOnUpdate` refuses updates once >0; no repair path |
| 9 | Deactivated players hidden on public page | **Bug/inconsistency** — public standings already show withdrawn players; only the public players list filters `active: true` |
| 10 | Edit link loses current tab | **Bug** — `editHref` and ModeToggle are tab-blind in both directions; partial map already exists in `src/lib/url/public-url.ts` |
| 11 | Hint on type change re tiebreaks | **Real gap** — convertType never touches tiebreakConfig; plus dead type-chips in edit form that fail silently |
| 12 | Region ranking list download | **Discoverability + missing export** — `/public/players/rankings` exists but isn't in the nav; no bounded download; filter bar missing advertised Verein/Verband controls |
| 13 | "FIDE Blitz" ×4 in rating-update dropdown | **Real bug** — null-`validityPeriod` lists duplicate forever (no unique constraint, no cleanup), `playerCount=0` ghosts not filtered, label discards `importedAt` |
| 14 | "nach Runde 11 von 11" on 13-round tournament | **Real bug** — `{total}` = completedRounds.length, not `tournament.rounds`; plus hardcoded English "s" plural in dashboard/WAM variants |

User decisions (AskUserQuestion): item 9 → always show with badge (no toggle); item 12 → CSV + JSON export; item 2 → one-off action, no schema change; items 1+12 → roll Verband/Bezirk filter to all 7 filter bars + /public/stats.

**Workflow**: per repo rules — each workstream in its own git worktree/branch, TDD (red → green), merge to master sequentially WS1→WS5. All new i18n keys authored in `de`+`en` and propagated to all 31 `messages/*.json` (parity test enforces).

---

## WS1 — Quick correctness fixes (branch `fix/arbiter-round-quick`)

### 1a. update-ratings misclassifies DWZ lists as FIDE (prereq for items 3/6/8)
`src/app/api/tournaments/[id]/players/update-ratings/route.ts:59-60`: `isFide = ratingList.type !== "NATIONAL"` treats `DWZ` as FIDE → matches on `fideId` and writes DWZ into `ratingInternational`. Fix: national ⇔ `type === "NATIONAL" || type === "DWZ"` → match on `nationalId`, write `ratingNational`. Tests in `update-ratings-guard.test.ts` sibling file.

### 1b. Item 4 — pairingEngine persistence
- Add `pairingEngine` to the hand-written field lists in `src/app/api/tournaments/[id]/copy/route.ts:91-99`, `src/app/api/tournaments/[id]/split/route.ts:163-171`, `src/lib/backup.ts:84-93, 384-393`.
- Introduce a shared `TOURNAMENT_CLONEABLE_FIELDS` constant (new `src/lib/tournament-cloneable-fields.ts`) consumed by all three + a drift test (pattern: `resort-policy.ts` + `resort-guard.test.ts`), so the next added column can't silently vanish on copy/restore.
- Wire `Stage.config.pairingEngine` (currently dead): in `src/app/api/tournaments/[id]/rounds/route.ts:1471, 4051` and `.../regenerate/route.ts:165`, prefer the active stage's `config.pairingEngine` over `tournament.pairingEngine` for stage tournaments.
- Fix silent save failure in `src/components/tournament/tournament-form.tsx:104-125`: surface API errors as sonner toast (approach from `docs/plans/fix-tiebreak-save-silent-failure.md`).

### 1c. Item 13 — rating-list dropdown dedupe
- `GET /api/rating-lists` (`src/app/api/rating-lists/route.ts:21-46`): add `playerCount: { gt: 0 }` (matches `search-query.ts:82` precedent).
- `upsertRatingList` (`src/lib/rating-lists/import-list.ts:49-56`): when `validityPeriod == null`, delete prior null-period lists of the same type before create ("keep newest", mirroring `fide-sync.ts:254-257`).
- Migration: dedupe existing rows (keep newest `importedAt` per `(type, validityPeriod)`), then add `@@unique([type, validityPeriod])` — hand-authored additive migration; NULLs need `NULLS NOT DISTINCT` or a partial approach — simplest: keep the code-level cleanup for null periods and constrain only non-null periods via partial unique index. **Migration impact**: deletes only orphan/duplicate RatingList rows (cascades their entries); lock trivial; rollback = drop index.
- Label: extend the state type in `src/components/tournament/player-table.tsx:167` with `importedAt`, render `FIDE Blitz (importiert 14.07.2026)` when `validityPeriod` is null. New i18n key `player.listImportedAt`.

### 1d. Item 14 — standings round label
- New unified ICU key `standings.standingsFooter`: `"Rangliste nach Runde {round} von {total} Runden ({completed} abgeschlossen)."` (+ en + 29 locales).
- Call sites: `src/app/public/tournaments/[slugOrId]/page.tsx:268-274` (pass `total: tournament.rounds`, `completed: completedRounds.length`); dashboard `src/app/(dashboard)/tournaments/[id]/standings/page.tsx:727-731` (individual) and `:303-307` (team — add `teamStandingsFooter` twin) replacing the five-key concatenation with its English `"s"` suffix; WAM group headers `standings/page.tsx:826-829` + public `page.tsx:896-899` get a proper ICU key too. Kiosk is correct — no change.
- Retire now-unused keys (`showingStandings`, `standingsAfterRound`, `completedRound`, `showingTeamStandings`) from all locales.

---

## WS2 — Rating semantics (branch `fix/arbiter-round-ratings`)

### 2a. Item 6 — prefer active club membership
- `src/lib/rating-lists/search-merge.ts`: add `pickMembershipRow()` that selects the authoritative row (`membershipActive === true` preferred) and source **both** `club` and `nationalId` from it (today `pickClub`:152-172 is active-aware but `nationalId` goes through `pickDisplayValue` → can mix rows).
- `update-ratings/route.ts:125`: only overwrite `data.club` when the matched entry is the active membership; for DWZ lists match by `pkz` (person) then select the active row — reuse the SQL idiom `("membershipActive" IS TRue) DESC` already used in 4 places (`refresh-rankings.ts:91-138` etc.).
- Public self-registration path `src/lib/rating-lists/dwz-search.ts:27-83`: dedupe per person (`pkz`) preferring the active row (route through `mergeRawEntries` or a light dedupe), so `/api/public/dwz/search` shows one row per human with the active club.
- Repair for existing wrong `Player.club`: the fixed update-ratings run now re-stamps the correct club — document that "Wertungen aktualisieren" heals it; no separate endpoint.

### 2b. Item 3 — Rapid/Blitz rating precedence
- Type-aware fallback: replace hardcoded `FIDE_FALLBACK_ORDER` (`src/components/tournament/player-search-modal.tsx:83-90`) with a per-flavour order: `FIDE_RAPID → [RAPID, STANDARD, BLITZ]`, `FIDE_BLITZ → [BLITZ, STANDARD, RAPID]`, `FIDE_STANDARD → [STANDARD, RAPID, BLITZ]` (pure helper next to `filter-by-type.ts`, unit-tested).
- Derive defaults from Bedenkzeittyp: in `tournament-form.tsx` and the wizard, when `timeControlType` is set to RAPID/BLITZ and `fideRatingType` is still at its default, auto-set `fideRatingType` accordingly + show an amber hint (existing `byeHint` pattern, `tournament-form.tsx:166-172`) recommending `sortingDisplay = INT_THEN_NAT_RATING` ("FIDE: erst Rapid/Blitz-Elo, dann Standard-Elo, dann DWZ"). No silent change of `sortingDisplay` for existing tournaments.
- Verify `getSortKey(INT_THEN_NAT_RATING)` in `src/lib/player-sorting.ts:15-29` implements per-player coalesce (Elo if present, else DWZ) rather than a two-key sort that groups Elo-less players; adjust + test if not.
- New-tournament defaults in `src/lib/validations/tournament.ts` stay unchanged for Standard.

### 2c. Item 8 — manual DWZ correction must reach the frozen snapshot
- Player edit sheet (`player-form.tsx` / PATCH `src/app/api/tournaments/[id]/players/[playerId]/route.ts:72-120`): when the arbiter edits `ratingNational`/`ratingInternational` on a tournament with rounds, offer a checkbox "Auch Turnier-Startwertung aktualisieren" (only enabled while the player has no completed games — exactly the late-entry case). When checked, the PATCH carries `refreezeAtStart: true` and `syncAtStartOnUpdate` (`src/lib/pairing/rating-snapshot.ts:57-83`) accepts the explicit override; audited via the existing `PLAYER_UPDATED` field diff.
- Fix display inconsistency: players-tab column `player-table.tsx:117` uses plain `??` while the rest uses the `>0` rule (`resolveStartRating`) — unify on `resolveStartRating`.
- Tests: extend `reset-rating-snapshot.test.ts` siblings; red test reproducing the Muster/Max sequence (add after R1 → PATCH rating → standings ratingOld must be the corrected value).

---

## WS3 — Public/players UX (branch `fix/arbiter-round-public-ux`)

### 3a. Item 9 — show inactive players publicly (always, with badge)
- Drop `active: true` in `src/app/public/tournaments/[slugOrId]/players/page.tsx:43-57`; render inactive rows with the standings treatment (opacity 0.5 + tag; see `player-table.tsx:429-444` and public standings `page.tsx:824-841`). Label: new key distinct from "Zurückgezogen" — `publicPlayers.inactive` ("inaktiv/vorangemeldet") since deactivated ≠ withdrawn.
- Count copy: "X aktiv / Y gemeldet" (replace `participantCount`); `src/lib/public/chrome-data.ts:37-39` gains `activePlayerCount` alongside total so the hero can show both.
- Sweep: `buildPlayersSection` in `src/lib/export/public-json.ts:185` includes inactive with an `active` flag. Leave portal route and category-classification queries active-only.

### 3b. Item 10 — preserve tab across public ↔ dashboard switch
- Extend `src/lib/url/public-url.ts`: fill the `""` SUBPATHS placeholders and add inverse `dashboardSubpathFor(tab: ChromeTab)` with the mapping: standings→/standings, pairings→/pairings, crosstable→/standings, players→/players, activity→/activity, photos→/media, register→/registrations, games→/broadcast, bracket→/pairings, description→/edit, portal→"" (fallback overview). Unit tests beside the existing ones.
- Public→dashboard: `PublicTournamentChrome` (`public-tournament-chrome.tsx:286-290`) appends the mapped suffix to `editHref` using the `activeTab` prop it already receives; same for `public-nav.tsx:121-125`. `mode-toggle-target.ts:34-39` gets the tab-aware target (pure helper, existing test file).
- Dashboard→public: `tournament-hero.tsx:109` and `computeModeToggleTarget("dashboard", …)` map the current dashboard tab to the public twin via `publicSubpathFor` (already used by the print banner) and use `publicSlug` when available.
- Bonus (agent finding, small): `editHref` in `chrome-data.ts:17-20` only checks owner/admin — use `getTournamentAccess` so FULL collaborators get the edit button too.

### 3c. Item 7 — make player-move discoverable
Feature exists (`src/lib/player-move.ts`, bulk `ArrowRightLeft` action). Fix the gate `player-table.tsx:378`: instead of hiding when `moveTargets.length === 0`, show the button disabled with a tooltip explaining why ("Turnier ist keiner Veranstaltung zugeordnet" / "kein Zielturnier ohne gestartete Runden" — keys exist partially: `player.moveNoSiblings`). Add a short paragraph to `arbiterHelp.players.move`. No backend change.

---

## WS4 — Settings UX (branch `feat/arbiter-round-settings-ux`)

### 4a. Item 5 — editable category rows
- Rework `src/components/tournament/category-config.tsx` tables (all four cards: AGE, AGE_MIN, RATING, gender rows) to always-editable cells, copying the sibling `prize-config.tsx:118-168` pattern (`updateRow(idx, field, value)`); keep the single existing "Kategorien speichern" button — backend PUT is already full-replace, zero API/schema work.
- Switch row identity from `name|genderFilter` composite to a stable client key (index/uuid) so renames don't break `removeItem`.
- Extract the add-time validations (min≤max, senior year range) into shared pure helpers (beside `category-config-save.ts`, unit-tested) and run them on edit too; Zod dup-name refinement already guards the PUT.
- Out of scope (noted, not shipped): PUT delete-recreate churns `CategoryConfig.id`s, breaking `?category=` deep links — pre-existing; file as follow-up.

### 4b. Item 11 — tiebreak hint on type change (+ dead chips fix)
- Add `RECOMMENDED_TIEBREAKS_BY_TYPE` map in `src/lib/tiebreak/types.ts` (RR/RR_TEAM → Sonneborn-Berger family first, no Buchholz; Swiss keeps current defaults) and have `POST /api/tournaments` (`route.ts:37-51`) consume it — fixes fresh RR getting Buchholz too.
- `ConvertTypeButton` dialog (`convert-type-button.tsx:60-81`): add a warning line (`tournament.convertTiebreakWarning`) when the current tiebreakConfig differs from the target type's recommendation, plus a checkbox "Empfohlene Feinwertungen für den neuen Modus setzen" (default off) → convertType route optionally rewrites tiebreakConfig (audited).
- Fix the dead type chips in the edit form: in `mode === "edit"` disable the chips with a hint pointing to the convert button on the overview page (the PUT rejects type changes unconditionally at `route.ts:246-260` and the failure is currently swallowed — WS1's toast fix covers the reporting half).

### 4c. Item 2 — randomize starting rank (one-off action)
- Resort endpoint `src/app/api/tournaments/[id]/players/resort/route.ts`: accept `{ mode: "RATING" | "RANDOM" }` (default RATING), branch at the sort (line ~78) using a Fisher–Yates shuffle — extract the existing triplicated shuffle (`rounds/route.ts:888-893`, `team/sort.ts:81-87`, `wam/group-assignment.ts:53`) into `src/lib/shuffle.ts` and reuse. Audit `reason: "random"`.
- UI: split-button/menu on "Startrangnummern neu sortieren" with "Zufällig mischen"; always confirm via the existing `resort-starting-rank-dialog.tsx` pattern with the amber FIDE warning (`common.sortByCurrentRatingNotFideCompliant` sibling key: "Zufällige Startrangliste ist nicht FIDE-konform…").
- R1 preflight `checkPairingOrder` (`src/lib/pairing/preflight-sort-check.ts:29-50`) will 409 on a shuffled list by design; the round-generation dialog's existing "Continue anyway"/`force` path handles it. Adjust the 409 dialog copy to mention randomized lists so the arbiter isn't confused.
- Team tournaments: `teams/sort` already supports `"random"` — mention in help text; no code change.

---

## WS5 — DSB Verband/Bezirk hierarchy + rankings export (branch `feat/verband-bezirk-rankings`)

Biggest item; migration involved.

### 5a. Ingest (gate for everything else)
- `src/lib/rating-lists/dwz-parser.ts`: `parseVereine` (:327) keeps cols 1–2 (`Landesverband`, `UebergeordneterVerband`); new `parseVerbaende()` for `verbaende.csv` (216 rows: code, lv, parent, name). Both files already inside the ZIP buffer — one change covers legacy + REST paths (converge at `importDwzZipBuffer`).
- Schema (hand-authored additive migration):
  - New `Verband` table: `code @id, lvCode, parentCode, name, depth` — replaced wholesale on each DWZ import (tiny).
  - `Club`: add `lvCode String?`, `bezirkCode String?` (from vereine.csv col 1–2, matched by `zps`); written by `refresh-clubs.ts` — decide ownership: these are importer-derived (unlike geo fields), so refresh MAY overwrite them.
  - `RankingEntry`: add `lvCode`, `bezirkCode` + `@@index` each; populated via the existing `LEFT JOIN "Club"` in `refresh-rankings.ts:439`. **No new columns/indexes on `RatingListEntry`** (hot-path constraint).
  - **Migration impact**: purely additive; nullable columns, no backfill lock; data populates on next DWZ import + clubs/rankings refresh. Rollback: drop columns/table. ⚠️ Note: prod `refreshRankings()` currently fails (~40min > tx timeout, see `docs/plans/ranking-refresh-perf.md` / memory) — Bezirk filters on RankingEntry-backed pages will only populate in prod once that's fixed; Club-backed `/public/stats` works regardless.
- Fixtures: real wertungsportal ZIP fixture already contains both CSVs; extend `expectations.json` + crafted anomalies (missing verbaende.csv, unknown parent code).

### 5b. Filters (items 1 + 12)
- Shared option source: small API/loader returning the Verband tree (LV level + Bezirk level, names from `Verband`), cached; feeds two dependent selects (Verband → Bezirk) added to all 7 filter bars (`ranking-filter-bar`, `talent-index-filter-bar`, `percentile-map-filter-bar`, `talent-filter-bar`, `perf-gap-filter-bar`, `milestone-filter-bar`, `talent-pipeline-filter-bar`) + their Zod schemas + query builders (each currently has the identical `state` pattern to copy: e.g. `src/lib/validations/ranking-query.ts:21` / `src/lib/rankings/ranking-query.ts:59`).
- Also add the missing advertised **Verein** filter control to `ranking-filter-bar` (param already supported by the query).
- `/public/stats`: `getRatingStats()` (`src/lib/clubs/rating-stats.ts:88`) gains optional `{ lvCode?, bezirkCode? }` — histograms join `Club` via vkz (or switch to `RankingEntry`); page gets a minimal filter bar.
- SEO presets: add `bezirk/<slug>` + `verband/<slug>` preset families in `src/lib/rankings/presets.ts` (follows the existing 2-segment `fed/<CODE>` shape); profile chips deep-link (`profile-chips.ts`).
- i18n: `rankings.filterVerband`, `rankings.filterBezirk`, etc. in all 31 locales. Fix the copy mismatches that fall out: `help/content.ts:382`, `rankings.entryLink`/`subtitle`.

### 5c. Rankings discoverability + download (item 12)
- Add `/public/players/rankings` to `src/components/nav/nav-links.ts` (public + dashboard blocks).
- New export routes `/api/public/players/rankings-export.json` + `.csv`: reuse `buildRankingWhere()`/`buildRankingOrderBy()` (already exported pure builders in `ranking-query.ts:50,75`), `wrapDirectoryExport()` + `jsonDownloadHeaders()` (`src/lib/export/public-directory-json.ts`, `public-json.ts:80`), cap 5000 like clubs export; CSV via a small serializer (check for an existing lightweight lib in deps before hand-rolling — repo rule).
- Export buttons on the rankings page next to the existing `PublicJsonExportButton`.

---

## Verification

Per WS: `npx vitest run <touched dirs>` (new red tests first per TDD), `npm run lint`, i18n parity via `npx vitest run src/i18n`. Full `npm test` before each merge.
- WS1: unit tests for field-list drift, update-ratings DWZ branch, rating-list GET filter, label rendering; snapshot the new ICU strings.
- WS2: red test reproducing Muster/Max (item 8) and the active-club case (item 6, fixture with A/P membership rows); sort-order tests for the fallback chains.
- WS3: `npm run test:e2e:api` for public players JSON shape; UI check via `npm run dev` — public players page shows inactive with badge, edit button lands on the matching dashboard tab from each public tab.
- WS4: component tests for category edit + convert dialog; resort RANDOM route test asserting shuffle + audit + preflight interplay.
- WS5: parser tests against the real wertungsportal fixture (C03 → "Bezirk Neckar-Fils"), refresh tests, export route caps; manual: dev DB is full production scale (~1.4M entries) — one DWZ import + clubs/rankings refresh (~1 min each), then filter for Württemberg/Neckar-Fils on /public/players/rankings and download CSV.

Screenshots-worth re-checking at the end against the five reported screenshots (categories editable, player club, rankings download, single FIDE Blitz entry, "Runde 11 von 13").
