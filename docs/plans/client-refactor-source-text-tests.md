# Client refactor: source-text tests, DOM pins and the UI baseline

Safety net for Issue 5 of [maintainability-refactoring.md](maintainability-refactoring.md)
(E2: the `apiFetch` sweep, E3: the component split). It answers three questions for
the agents that move client code:

1. Which vitest tests read a client file **as text**, and what do they require? A
   test whose scan target loses the code it looks for fails, or, with a negated
   assertion, silently passes.
2. Which characterization tests pin the rendered markup, and what can they not see?
3. Which Playwright UI specs cover the interactions static rendering misses, and
   how did they do before any code moved?

The `apiFetch` call-site survey and the sweep rules are in
[client-api-fetch-sweep-guide.md](client-api-fetch-sweep-guide.md).

## How the inventory was made

The whole suite (1,141 files, 16,420 tests) ran once with a temporary vitest setup
file that wrapped `fs.readFileSync`, `fs.readFile` and `fs.promises.readFile` and
logged every read of a `.ts`/`.tsx` file under `src/components` or `src/app`
together with the running test file (`expect.getState().testPath`). The setup file
was removed afterwards and never committed. No test imports sources with `?raw`
or `import.meta.glob`, so the log is complete.

Result, excluding reads of `src/app/api/**` route files (server code, covered by
the Issue 2 tooling):

| | Tests |
|---|---|
| Read a client file by path (`src/components/**` or a `"use client"` file in `src/app`) | 87 (86 plus the path pins inside `src/i18n/__tests__/key-usage.test.ts`) |
| ... of which pin one of the six split targets | 25 plus `key-usage.test.ts` |
| Directory-wide scanners (walk the tree, no fixed path) | 4: `namespaced-key-existence`, `no-hardcoded-strings`, `metadata-icu-usage`, the walker part of `key-usage` |
| Read server pages/layouts under `src/app` (not part of E2/E3) | 67 reads, not listed here |

Counts per split target (path-pinning tests): pairings-view 9 (+ key-usage),
team-pairings-view 7, knockout-view 8, player-table 5, tournament-form 4
(+ key-usage), tournament-wizard 2. Several tests read more than one of them.

## The scan helper

`src/test/read-component-sources.ts`:

- `readComponentSources(entry)` returns the entry file followed by every file listed
  for it in `COMPONENT_SOURCES`, joined with `"\n"`; `readScanSource(path)` expands a
  manifest entry and reads any other file as-is.
- After the split the manifest lists, per entry: `pairings-view` and its 14 siblings
  (types, table, `round-api`, `round-logic`, the four `use-*` hooks, generation
  dialogs, empty state, round selector, toolbar, manual editor, dialogs);
  `team-pairings-view` with `pairing-types`, `round-api`, `round-logic`,
  `generation-dialogs`; `knockout-view` with `round-api`, `pairing-types`;
  `player-table` with its 9 siblings; `tournament-form` with `form/` (submit hook and
  request, context, field helpers, the tab and section components);
  `tournament-wizard` with `form/wizard-*` and `form/field-helpers`. A module shared
  by several components is listed under each of them.
- **When code moves into a sibling, add the sibling to the entry's list in the same
  commit.** The manifest guard in `src/test/__tests__/read-component-sources.test.ts`
  walks each entry's in-folder imports (transitively through the entry's own files)
  and fails on a reached sibling that is neither listed nor in
  `STANDALONE_SIBLINGS` (self-contained modules that predate the split and are read
  by path).

What the helper does NOT solve:

- **Order and slice anchors.** `indexOf(a) < indexOf(b)` and `slice(indexOf(a),
  indexOf(b))` only mean something while both anchors live in one file (entry first,
  then siblings in list order). The ones that survived the split are marked
  "order/slice" below; each pair still sits in one file.
- **Indentation-anchored regexes** (slices ending at `\n  }\n`) break when a
  function moves into a hook; such tests were re-anchored on the hook's file.
- **Translator-namespace scans.** `key-usage.test.ts` maps `t` / `tc` / `tTabs` / …
  to fixed namespaces per entry; siblings keep the same variable names bound to the
  same namespaces and call `useTranslations` themselves.
- **Negated scans.** A `not.toMatch` over a concatenation can start failing (or pass
  vacuously) when a shared module joins the list: the colour-swap scope test now
  excludes `round-api.ts`, the module that defines `swapPairingColors`, and scans
  the views' other files for both the endpoint and the function name.
- **Symbol imports.** Tests import `PairingsTable` and `formatPairedTime` from
  `../pairings-view`, which re-exports them.

## Path-pinned scans of the six split targets

Every test reads its target through `readComponentSources` / `readScanSource`. The
column "Anchors now in" names the files holding what the test looks for; request
shapes (`fetch(`, `res.ok`, `JSON.stringify`) were re-pinned on the `apiFetch` /
`*-api.ts` form (`body: { … }`, `method: "…"`), keeping each assertion's intent.

### `pairings-view.tsx`

| Test | Anchors now in | Hazards |
|---|---|---|
| `pairing/__tests__/color-swap-gating.test.ts` | `round-logic` (`canSwapColors`, `canEdit`, `colorSwapWouldRelock`), `use-round-actions` (`requestColorSwap`, `submitColorSwap`, toasts), `pairings-dialogs` (confirm dialog, break-glass), `pairings-table` (row button), `manual-pairing-editor` (lucide import line), `pairings-view` (later-rounds banner) | Exact import line; scope test over the team / knockout files (see above) |
| `pair-remaining.test.ts` | `round-api` (`body: { keepPaired: true }`, exactly one pairings PATCH), `round-logic`, `pairings-view` (`countUnpairedPlayers(localPairings)`), `round-toolbar` (keys) | Count-based |
| `paired-time.test.ts` | `round-toolbar` (`t("pairedAt", { time })`), `pairing-types`, `use-generation-gate` | Symbol import |
| `read-only-gating.test.ts` | `pairings-empty-state`, `round-toolbar`, `round-selector` (checklist toggle), `pairings-table`, `pairings-view` (chess960 gates) | Multi-line JSX regexes |
| `rematch-excluderound-call-sites.test.ts` | `use-generation-gate`, `use-pairing-editor` (two `fetchOpponentHistory(…)` calls) | Count-based |
| `scores-before-display.test.tsx` | `manual-pairing-editor` (`<SortableContext` … `</SortableContext>`, `<AddPlayerPanel`), `pairings-view` (`<PairingsTable`), `use-round-data` (scores state) | Order/slice (both anchors in `manual-pairing-editor`) |
| `sort-and-continue-callers.test.ts` | `use-generation-gate` (`handleSortAndContinue` → `handleContinueAnyway`) | Order/slice |
| `sort-warning-no-toast.test.ts`, `unrated-lottery-no-toast.test.ts` | `use-generation-gate` (409 block before the 400 block, each to its `return;`); `round-api` (`apiFetch<…>(roundsUrl(tournamentId, opts)`) | Order/slice |
| `i18n/__tests__/key-usage.test.ts` | all files of the entry | Translator names |

### `team-pairings-view.tsx` and `knockout-view.tsx`

Not split; their anchors (`read-only-gating`, `scores-before-display`,
`team-pairings-view-home-away-result`, `knockout-view-tiebreak-label`,
`knockout-view-uses-match-status`, `list-view-multi-game`, `state-sync`, and the
sort / unrated slices) all live in the entry file. The colour-swap scope test scans
every listed file but `round-api.ts`.

### `player-table.tsx`

| Test | Anchors now in | Hazards |
|---|---|---|
| `tournament/__tests__/player-table-read-only.test.ts` | `player-table` (columns `useMemo` deps, empty state), `player-table-detail-columns` (actions column, group chip gate), `player-table-toolbar` (read affordances before the first `{!readOnly && (`), `player-table-dialogs` (four mount gates), `use-player-actions` + `player-table-api` (rating-lists load) | Order (toolbar), deps array text |
| `player-table-reset-snapshot.test.ts` | `player-table` / `player-table-toolbar` (`hasFrozenSnapshot`, trigger), `use-player-actions` (`handleResetSnapshot`), `player-table-api` (URL, method) | Slice on the hook's indentation |
| `resort-errors.test.ts`, `resort-fide-break-glass.test.ts` | `use-player-actions` (`handleResortPreRounds`, `createResortActions(`), `player-table-dialogs` (break-glass dialog) | Negated `fetch(` inside the slice |
| `starting-order-notice.test.tsx` | `player-table` | – |

### `tournament-form.tsx`

| Test | Anchors now in | Hazards |
|---|---|---|
| `tournament/__tests__/event-search-field-wiring.test.ts` | `form/general-basics-section` | Exact import path |
| `knockout-select-items.test.ts` | `form/general-knockout-section` | Slice around each `value={values.<field>` |
| `readonly-gating.test.ts` | `tournament-form` (tablist before the one `<fieldset>`, every tab panel inside it, submit gate, collaborators / danger zone gates), `form/self-service-tab` (invite panel), `form/use-tournament-submit` (`if (readOnly) return;`) | Order (tablist / fieldset span stay in the entry) |
| `tournament-form-numeric-coercion.test.ts` | `form/general-rounds-section`, `form/other-scoring-section` | – |
| `i18n/__tests__/key-usage.test.ts` | all files of the entry | Translator names |

### `tournament-wizard.tsx`

| Test | Anchors now in | Hazards |
|---|---|---|
| `tournament/__tests__/stage-builder-render.test.tsx` | `tournament-wizard`, `form/wizard-type-step` (`{MULTI_STAGE_WIZARD_ENABLED && (`) | Translator names `t` / `tStages` |
| `wizard-multi-stage.test.tsx` | `tournament-wizard` (submit, resume, `selectType` / `selectMultiStage` / `goNext` slices, `apiFetch<{ id: string }>("/api/tournaments"` before `submitStagePipeline({`), `form/wizard-type-step`, `form/wizard-review` | Order/slice (all pairs in the entry) |

Render tests (`wizard-dom-pin`, `generation-suppression`, `scores-before-display`,
the DOM pins below) survive moves as long as the exports stay.

## Directory-wide scanners

These walk the tree, so a new sibling file is picked up automatically. What can go
wrong when code moves:

- `src/i18n/__tests__/namespaced-key-existence.test.ts`: resolves `X("key")` to the
  closest preceding `const X = useTranslations("ns")` **in the same file**. A child
  component that receives `t` as a prop is not checked at all (silent coverage
  loss). Extracted components should call `useTranslations` themselves.
- `src/i18n/__tests__/no-hardcoded-strings.test.ts`: scans `components/tournament`,
  `pairing`, `public`, `reports`, `rating-list` for hardcoded English button/heading
  and toast text. New files in those directories are covered; new directories are not.
- `src/i18n/__tests__/metadata-icu-usage.test.ts`: every `.tsx` under `src/app`.
- `src/i18n/__tests__/key-usage.test.ts` (walker part): every `useTranslations`
  namespace has a top-level key in `en.json`.

## Path-pinned scans of the other client files

Generated from the read log. One row per (target, test); the literal anchors are the
test's first `toMatch` / `toContain` arguments (whole test file, so a test that
reads several files shows the same anchors under each). "Fetch-shape tokens" lists
which of `fetch(`, `res.ok`, `res.status`, `Content-Type`, `.json()`, `method:`,
`JSON.stringify` appear in the test, i.e. which tests an `apiFetch` conversion of
that file may have to update.

### `src/app/error.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/app/__tests__/error-boundary-pages.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /useTranslations\(\s*["']errorPage["']\s*\)/ ``<br>`` /useEffect\([\s\S]*console\.error\([\s\S]*error/ ``<br>`` /onClick=\{reset\}/ ``<br>`` /import\s+Link\s+from\s+["']next\/link["']/ ``<br>`` /<Link\s+href=\{?["']\/["']?\}?/ ``<br>… +10 more |

### `src/app/public/tournaments/[slugOrId]/portal/portal-client.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/public/__tests__/portal-byes-future-rounds.test.tsx` | – | – | `` '"FUTURE"' ``<br>`` /roundNumber/ ``<br>`` /id:\s*string\s*\\|\s*null/ ``<br>`` /ex\.status === "APPROVED" && r\.status !== "PAIRED"/ ``<br>`` 't("requestReview")' ``<br>`` /===\s*"PAIRED"/ ``<br>… +1 more |

### `src/app/register/page.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/app/register/__tests__/register-error-handling.test.ts` | res.ok, JSON.stringify | – | `` /if\s*\(\s*!res\.ok\s*\)\s*\{/ ``<br>`` /setError\(data\.error \\|\\| t\(["']registrationFailed["']\)\)/ ``<br>`` /setLoading\(false\)/ ``<br>`` /return;/ ``<br>`` !/signIn\(/ ``<br>`` /const result = await signIn\(/ ``<br>… +9 more |
| `src/app/register/__tests__/register-redirect.test.ts` | fetch( | – | `` /fetch\(\s*["']\/api\/auth\/session["']/ ``<br>`` /role\s*===\s*["']PLAYER["'][\s\S]*router\.push\(\s*["']\/me["']/ ``<br>`` /router\.push\(\s*["']\/admin["']/ ``<br>`` /router\.push\(\s*["']\/tournaments["']/ `` |

### `src/components/account/api-tokens-manager.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/account/__tests__/api-tokens-manager.test.tsx` | method: | – | `` 'id="api-token-name"' ``<br>`` "apiTokens.nameLabel" ``<br>`` 'value="READ"' ``<br>`` 'value="READ_WRITE"' ``<br>`` "apiTokens.scopeLabel" ``<br>`` "apiTokens.destructiveLabel" ``<br>… +50 more |

### `src/components/account/api-tokens-table.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/account/__tests__/api-tokens-manager.test.tsx` | method: | – | `` 'id="api-token-name"' ``<br>`` "apiTokens.nameLabel" ``<br>`` 'value="READ"' ``<br>`` 'value="READ_WRITE"' ``<br>`` "apiTokens.scopeLabel" ``<br>`` "apiTokens.destructiveLabel" ``<br>… +50 more |

### `src/components/admin/admin-tabs.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/app/(dashboard)/admin/__tests__/admin-super-admin-surfaces.test.ts` | – | – | `` /getCurrentUserRole\(/ ``<br>`` !/as\s*\{\s*role\?:\s*string\s*\}/ ``<br>`` /role\s*!==\s*["']SUPER_ADMIN["']/ ``<br>`` /redirect\(["']\/admin\/jobs["']\)/ ``<br>`` /getCurrentUserRole\(/ ``<br>`` !/as\s*\{\s*role\?:\s*string\s*\}/ ``<br>… +16 more |

### `src/components/admin/trigger-buttons.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/app/(dashboard)/admin/__tests__/admin-super-admin-surfaces.test.ts` | – | – | `` /getCurrentUserRole\(/ ``<br>`` !/as\s*\{\s*role\?:\s*string\s*\}/ ``<br>`` /role\s*!==\s*["']SUPER_ADMIN["']/ ``<br>`` /redirect\(["']\/admin\/jobs["']\)/ ``<br>`` /getCurrentUserRole\(/ ``<br>`` !/as\s*\{\s*role\?:\s*string\s*\}/ ``<br>… +16 more |

### `src/components/admin/user-table.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/admin/__tests__/user-tokens-dialog.test.ts` | method: | – | `` /^["']use client["']/m ``<br>`` 'from "@/components/ui/dialog"' ``<br>`` /`\/api\/admin\/users\/\$\{encodeURIComponent\(user\.id\)\}\/tokens`/ ``<br>`` /\/tokens\/\$\{encodeURIComponent\(token\.id\)\}/ ``<br>`` 'method: "DELETE"' ``<br>`` 'from "@/components/account/api-tokens-table"' ``<br>… +10 more |

### `src/components/admin/user-tokens-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/admin/__tests__/user-tokens-dialog.test.ts` | method: | – | `` /^["']use client["']/m ``<br>`` 'from "@/components/ui/dialog"' ``<br>`` /`\/api\/admin\/users\/\$\{encodeURIComponent\(user\.id\)\}\/tokens`/ ``<br>`` /\/tokens\/\$\{encodeURIComponent\(token\.id\)\}/ ``<br>`` 'method: "DELETE"' ``<br>`` 'from "@/components/account/api-tokens-table"' ``<br>… +10 more |

### `src/components/charts/measured-chart.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/__tests__/ui-overflow-fixes.test.ts` | – | – | `` /minWidth:\s*0/ ``<br>`` "textOverflow:" ``<br>`` /whiteSpace:\s*"nowrap"/ ``<br>`` "MeasuredChart" ``<br>`` !"<ResponsiveContainer" ``<br>`` !/ResponsiveContainer,?\n/ ``<br>… +2 more |

### `src/components/clubs/club-directory.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/club-directory-behavior.test.ts` | – | – | `` /setTimeout\(load,\s*200\)/ ``<br>`` /return\s*\(\)\s*=>\s*clearTimeout\(id\)/ ``<br>`` /function onFilterChange\(setter: \(v: string\) => void\) \{/ ``<br>`` /setPage\(1\)/ ``<br>`` /setPage\(1\)/ ``<br>`` /setSort\(/ ``<br>… +8 more |

### `src/components/clubs/club-location-map-canvas.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/club-location-map-ssr-guard.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /dynamic\(/ ``<br>`` /ssr:\s*false/ ``<br>`` !/from\s+["']react-leaflet["']/ ``<br>`` !/from\s+["']leaflet["']/ ``<br>`` !/import\s+["']leaflet\/dist\/leaflet\.css["']/ ``<br>… +4 more |

### `src/components/clubs/club-location-map.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/club-location-map-ssr-guard.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /dynamic\(/ ``<br>`` /ssr:\s*false/ ``<br>`` !/from\s+["']react-leaflet["']/ ``<br>`` !/from\s+["']leaflet["']/ ``<br>`` !/import\s+["']leaflet\/dist\/leaflet\.css["']/ ``<br>… +4 more |

### `src/components/clubs/club-map-canvas.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/club-map-ssr-guard.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /dynamic\(/ ``<br>`` /ssr:\s*false/ ``<br>`` !/from\s+["']react-leaflet["']/ ``<br>`` !/from\s+["']react-leaflet-cluster["']/ ``<br>`` !/from\s+["']leaflet["']/ ``<br>… +8 more |

### `src/components/clubs/club-map.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/club-map-ssr-guard.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /dynamic\(/ ``<br>`` /ssr:\s*false/ ``<br>`` !/from\s+["']react-leaflet["']/ ``<br>`` !/from\s+["']react-leaflet-cluster["']/ ``<br>`` !/from\s+["']leaflet["']/ ``<br>… +8 more |

### `src/components/clubs/club-roster.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/club-roster-sort.test.ts` | – | – | `` /useState<SortKey>\("DWZ"\)/ ``<br>`` /useState<"asc" \\| "desc">\("desc"\)/ ``<br>`` /a\.name\.localeCompare\(b\.name, "de"\)/ ``<br>`` /\(a\.ratings\[sortKey\] \?\? -1\) - \(b\.ratings\[sortKey\] \?\? -… ``<br>`` /if \(key === sortKey\)/ ``<br>`` /setDir\(\(d\) => \(d === "asc" \? "desc" : "asc"\)\)/ ``<br>… +6 more |

### `src/components/clubs/player-lookup.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/clubs/__tests__/player-lookup-behavior.test.ts` | – | – | `` /if \(q\.trim\(\)\.length < 2 && club\.trim\(\)\.length < 2\) \{/ ``<br>`` /setEntries\(\[\]\);\s*return;/ ``<br>`` /setTimeout\(load,\s*250\)/ ``<br>`` /const canExport = q\.trim\(\)\.length >= 2 \\|\\| club\.trim\(\)\.le… ``<br>`` /disabled=\{!canExport\}/ ``<br>`` /loading\s*\?\s*t\("searching"\)/ ``<br>… +4 more |

### `src/components/dwz/dwz-history-chart.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/__tests__/ui-overflow-fixes.test.ts` | – | – | `` /minWidth:\s*0/ ``<br>`` "textOverflow:" ``<br>`` /whiteSpace:\s*"nowrap"/ ``<br>`` "MeasuredChart" ``<br>`` !"<ResponsiveContainer" ``<br>`` !/ResponsiveContainer,?\n/ ``<br>… +2 more |

### `src/components/event/event-form.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/event/__tests__/event-form-behavior.test.ts` | – | – | `` /mode === "create" \? "\/api\/events" : `\/api\/events\/\$\{initial… ``<br>`` /mode === "create" \? "POST" : "PUT"/ ``<br>`` /mode === "edit" \? \(\s*<button[\s\S]*?onClick=\{onDelete\}/ ``<br>`` /\) : \(\s*<span \/>\s*\)/ ``<br>`` /router\.push\(`\/events\/\$\{result\.id\}\/edit`\)/ ``<br>`` /if \(!initialData\?\.id\) return;/ ``<br>… +8 more |

### `src/components/event/event-members-section.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/event/__tests__/event-members-section.test.ts` | – | – | `` !/<p[^>]*>\{tc\("loading"\)\}<\/p>/ ``<br>`` "/api/tournaments/${tournamentId}/event" ``<br>`` "/api/events/${eventId}/eligible-tournaments" `` |

### `src/components/landing/animated-stat-number.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/animated-stat-number.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /useCountUp/ ``<br>`` /from\s+["']@\/hooks\/use-count-up["']/ ``<br>`` /format\s*\?\?/ ``<br>`` /toLocaleString/ `` |

### `src/components/landing/landing-explorer.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/landing-explorer-behavior.test.ts` | – | – | `` /if \(isDefaultState\(filter, page\)\) return;/ ``<br>`` /if \(queryKey !== prevQueryKey\) \{\s*setPrevQueryKey\(queryKey\);… ``<br>`` /\}, \[searchParams\.toString\(\)\]\);/ ``<br>`` /let cancelled = false;/ ``<br>`` /if \(!cancelled && d\) setData\(d\);/ ``<br>`` /return \(\) => \{\s*cancelled = true;\s*\};/ ``<br>… +5 more |

### `src/components/landing/landing-filter-bar.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/landing-filter-bar-behavior.test.ts` | – | – | `` /const dirty =\s*value\.q !== "" \\|\\|\s*value\.types\.length > 0 \\|… ``<br>`` /onChange\(\{ q: "", types: \[\], statuses: \[\], sort: "date_desc"… ``<br>`` /\{dirty && \(\s*<button/ ``<br>`` /arr\.includes\(v\) \? arr\.filter\(\(x\) => x !== v\) : \[\.\.\.ar… ``<br>`` /setTimeout\(\(\) => \{\s*lastPushedRef\.current = qLocal;\s*onChan… ``<br>`` /from\s+["']@\/lib\/landing\/search-sync["']/ ``<br>… +4 more |

### `src/components/landing/landing-map.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/landing-map-behavior.test.ts` | JSON.stringify | – | `` /if \(loading\) return/ ``<br>`` /if \(error \\|\\| !data \\|\\| data\.points\.length === 0\) \{/ ``<br>`` /\{t\("mapWithoutCoords"\)\}/ ``<br>`` /const filterKey = JSON\.stringify\(\[\s*filter\.q,\s*\[\.\.\.filte… ``<br>`` /if \(filterKey !== prevFilterKey\) \{\s*setPrevFilterKey\(filterKe… ``<br>`` /if \(!cancelled\) setData\(d\);/ ``<br>… +4 more |
| `src/components/landing/__tests__/map-ssr-guard.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /dynamic\(/ ``<br>`` /ssr:\s*false/ ``<br>`` !/from\s+["']react-leaflet["']/ ``<br>`` !/from\s+["']react-leaflet-cluster["']/ ``<br>`` !/from\s+["']leaflet["']/ ``<br>… +5 more |

### `src/components/landing/live-ticker.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/live-ticker.test.ts` | – | – | `` /^["']use client["'];/m ``<br>`` '"/api/public/live-standings"' ``<br>`` /setInterval\([\s\S]*?\}\s*,\s*30000\)/ ``<br>`` "clearInterval" ``<br>`` "items.length === 0" ``<br>`` /return null/ `` |

### `src/components/landing/map-canvas.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/map-ssr-guard.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /dynamic\(/ ``<br>`` /ssr:\s*false/ ``<br>`` !/from\s+["']react-leaflet["']/ ``<br>`` !/from\s+["']react-leaflet-cluster["']/ ``<br>`` !/from\s+["']leaflet["']/ ``<br>… +5 more |

### `src/components/landing/saved-row.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/saved-row-behavior.test.ts` | – | – | `` /if \(!hydrated \\|\\| saved\.length === 0 \\|\\| items\.length === 0\)… ``<br>`` /if \(!hydrated \\|\\| saved\.length === 0\) \{/ ``<br>`` /setItems\(\[\]\);\s*return;/ ``<br>`` /const set = new Set\(saved\);/ ``<br>`` /setItems\(data\.items\.filter\(\(t\) => set\.has\(t\.id\)\)\);/ ``<br>`` /opacity: loading \? 0\.6 : 1/ ``<br>… +1 more |

### `src/components/landing/tournament-card.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/__tests__/ui-overflow-fixes.test.ts` | – | – | `` /minWidth:\s*0/ ``<br>`` "textOverflow:" ``<br>`` /whiteSpace:\s*"nowrap"/ ``<br>`` "MeasuredChart" ``<br>`` !"<ResponsiveContainer" ``<br>`` !/ResponsiveContainer,?\n/ ``<br>… +2 more |
| `src/components/landing/__tests__/tournament-card.test.ts` | – | – | (structural: slices/counts, see file) |

### `src/components/landing/tournaments-sparkline.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/landing/__tests__/tournaments-sparkline.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /MeasuredChart/ ``<br>`` /from\s+["']@\/components\/charts\/measured-chart["']/ ``<br>`` /AreaChart/ ``<br>`` /from\s+["']recharts["']/ ``<br>`` /dataKey=["']count["']/ ``<br>… +2 more |

### `src/components/language-switcher.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/active-link.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/mobile-nav.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/mobile-nav-auth-branch.test.ts` | – | – | `` /\{isAuthenticated && userName \? \(/ ``<br>`` /\) : \(\s*<Link href="\/login"/ ``<br>`` /t\(roleLabelKey\[userRole\] \?\? "roleViewer"\)/ ``<br>`` /\{userRole && \(\s*<Badge/ ``<br>`` /<form action=\{signOutAction\}>/ `` |
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/nav-links.ts` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/app/help/__tests__/help-links.test.ts` | – | – | `` '"/help"' ``<br>`` 'href="/help"' ``<br>`` 'href="/help"' ``<br>`` 'href="/help"' `` |
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/navbar.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/role-config.ts` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/tournament-nav.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/nav/user-menu.tsx` (3)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/app/(dashboard)/account/tokens/__tests__/page.test.ts` | – | – | `` /if\s*\(\s*!session\?\.user\?\.id\s*\)\s*redirect\(["']\/login\?nex… ``<br>`` 'getTranslations("pageTitle")' ``<br>`` 't("apiTokens")' ``<br>`` "listApiTokensForUser(session.user.id)" ``<br>`` "serializeApiToken" ``<br>`` "<ApiTokensManager" ``<br>… +4 more |
| `src/app/help/__tests__/help-links.test.ts` | – | – | `` '"/help"' ``<br>`` 'href="/help"' ``<br>`` 'href="/help"' ``<br>`` 'href="/help"' `` |
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |

### `src/components/pairing/exclusion-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/pairing/__tests__/exclusion-dialog.test.ts` | res.ok, method:, JSON.stringify | – | `` /useEffect\(\(\) => \{\s*if \(!open\) return;/ ``<br>`` /if \(next\.has\(playerId\)\) \{\s*next\.delete\(playerId\);\s*\} e… ``<br>`` /const next = new Set\(prev\);/ ``<br>`` /\.filter\(\(p: \{ active: boolean \}\) => p\.active\)/ ``<br>`` /isExcluded && isPaired/ ``<br>`` /t\("inPairings"\)/ ``<br>… +4 more |

### `src/components/pairing/forbidden-pairs-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/pairing/__tests__/forbidden-pairs-dialog.test.ts` | – | – | `` /if \(!player1Id \\|\\| !player2Id \\|\\| player1Id === player2Id\) ret… ``<br>`` /\(p\.player1\.id === player1Id && p\.player2\.id === player2Id\) \… ``<br>`` /if \(exists\) return;/ ``<br>`` /setPlayer1Id\(""\);/ ``<br>`` /setPlayer2Id\(""\);/ ``<br>`` /disabled=\{!player1Id \\|\\| !player2Id \\|\\| player1Id === player2Id… ``<br>… +6 more |

### `src/components/pairing/seeding-editor.tsx` (3)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/pairing/__tests__/read-only-gating.test.ts` | – | – | `` /readOnly\?\:\s*boolean/ ``<br>`` /readOnly\s*=\s*false/ ``<br>`` /getTournamentAccess\(id\)/ ``<br>`` !/checkTournamentPermission/ ``<br>`` /access\?\.readOnly\s*\?\?\s*true/ ``<br>`` /access\?\.canAccessConfig\s*\?\?\s*false/ ``<br>… +24 more |
| `src/components/pairing/__tests__/seeding-editor-rating-and-sort.test.ts` | – | – | `` /ratingPreference === "DWZ" \? p\.ratingNational : p\.ratingInterna… ``<br>`` /\.sort\(\(a, b\) => ratingFor\(b\) - ratingFor\(a\)\)/ ``<br>`` /setPlayers\(\(prev\) =>/ ``<br>`` /for \(let i = next\.length - 1; i > 0; i--\)/ ``<br>`` /const j = Math\.floor\(Math\.random\(\) \* \(i \+ 1\)\)/ ``<br>`` /\[next\[i\], next\[j\]\] = \[next\[j\], next\[i\]\];/ ``<br>… +3 more |
| `src/components/pairing/__tests__/state-sync.test.ts` | – | – | (structural: slices/counts, see file) |

### `src/components/pairing/tied-match-resolver.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/pairing/__tests__/tied-match-resolver.test.tsx` | fetch( | – | `` 'useTranslations("knockout")' ``<br>`` !/fetch\(['"`][^'"`]*resolve-tied-match/ ``<br>`` "onResolve(" ``<br>`` "allPicked" ``<br>`` "disabled={!allPicked \|\| submitting}" ``<br>`` /onAllResolved\(\)/ ``<br>… +3 more |

### `src/components/print/dashboard-print-row.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/print/__tests__/dashboard-print-row.test.ts` | – | – | `` /^["']use client["'];?/m ``<br>`` /if\s*\(!liveUrl\)\s*return\s+null/ ``<br>`` /from\s+["']@\/lib\/url\/public-url["']/ ``<br>`` /buildPublicTournamentUrl\(\s*origin\s*,\s*slugOrId\s*,\s*publicSub… ``<br>`` /<PrintBanner\s+liveUrl=\{liveUrl\}\s*\/>/ ``<br>`` /<PrintButton[\s\S]*?liveUrl=\{liveUrl\}/ ``<br>… +4 more |

### `src/components/print/print-banner.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/print/__tests__/print-confirm-dialog.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /from\s+["']@\/components\/ui\/alert-dialog["']/ ``<br>`` /AlertDialogTitle/ ``<br>`` /AlertDialogDescription/ ``<br>`` /useTranslations\(\s*["']print["']\s*\)/ ``<br>`` /continuePrint/ ``<br>… +22 more |

### `src/components/print/print-button.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/print/__tests__/print-confirm-dialog.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /from\s+["']@\/components\/ui\/alert-dialog["']/ ``<br>`` /AlertDialogTitle/ ``<br>`` /AlertDialogDescription/ ``<br>`` /useTranslations\(\s*["']print["']\s*\)/ ``<br>`` /continuePrint/ ``<br>… +22 more |

### `src/components/print/print-confirm-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/print/__tests__/print-confirm-dialog.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /from\s+["']@\/components\/ui\/alert-dialog["']/ ``<br>`` /AlertDialogTitle/ ``<br>`` /AlertDialogDescription/ ``<br>`` /useTranslations\(\s*["']print["']\s*\)/ ``<br>`` /continuePrint/ ``<br>… +22 more |

### `src/components/profile/career-dwz-card.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/__tests__/ui-overflow-fixes.test.ts` | – | – | `` /minWidth:\s*0/ ``<br>`` "textOverflow:" ``<br>`` /whiteSpace:\s*"nowrap"/ ``<br>`` "MeasuredChart" ``<br>`` !"<ResponsiveContainer" ``<br>`` !/ResponsiveContainer,?\n/ ``<br>… +2 more |

### `src/components/public/portal-byes.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/public/__tests__/portal-byes-future-rounds.test.tsx` | – | – | `` '"FUTURE"' ``<br>`` /roundNumber/ ``<br>`` /id:\s*string\s*\\|\s*null/ ``<br>`` /ex\.status === "APPROVED" && r\.status !== "PAIRED"/ ``<br>`` 't("requestReview")' ``<br>`` /===\s*"PAIRED"/ ``<br>… +1 more |

### `src/components/public/public-tournament-chrome.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/public/__tests__/chrome-rounds-played.test.tsx` | – | – | `` 'roundsPlayedLabel' ``<br>`` 'roundsPlayedValue' ``<br>`` /roundsPlayed !== undefined/ ``<br>`` !/<span className="l">\{tc\("round"\)\}<\/span>/ ``<br>`` /roundsPlayed > 0/ ``<br>`` !/roundsPlayed !== undefined && tournament\.status === "IN_PROGRESS"/ `` |
| `src/components/public/__tests__/status-in-progress-hint.test.tsx` | – | – | `` 'statusInProgressHint' ``<br>`` /title=\{tStatus\("statusInProgressHint"\)\}/ `` |

### `src/components/rating-list/fide-import.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/rating-list/__tests__/fide-import-behavior.test.ts` | – | – | `` /\(\["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"\] as const\)\.map\… ``<br>`` /const isImporting = importing !== null;/ ``<br>`` /throw new Error\(err\.error \\|\\| t\("failedImport"\)\);/ ``<br>`` /setError\(e instanceof Error \? e\.message : t\("failedImportFide"… ``<br>`` /formData\.append\("type", fileType\)/ ``<br>`` /formData\.append\("file", file\)/ ``<br>… +5 more |

### `src/components/rating-list/national-import.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/rating-list/__tests__/national-import-behavior.test.ts` | – | order/slice | `` /h === "name" \\|\\| h === "player" \\|\\| h === "player name"\)\s*retu… ``<br>`` /h === "rating" \\|\\| h === "elo" \\|\\| h === "rtg"\)\s*return "rating"/ ``<br>`` /h === "id" \\|\\| h === "national id" \\|\\| h === "nationalid" \\|\\| h… ``<br>`` /h === "fide id" \\|\\| h === "fideid" \\|\\| h === "fide_id" \\|\\| h ==… ``<br>`` /const h = header\.toLowerCase\(\)\.trim\(\);/ ``<br>`` /return "skip";\s*$/ ``<br>… +21 more |

### `src/components/rating-list/rating-list-table.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/rating-list/__tests__/rating-list-table-behavior.test.ts` | res.ok | – | `` /const FIDE_TYPES = new Set\(\["FIDE_STANDARD", "FIDE_RAPID", "FIDE… ``<br>`` /if \(FIDE_TYPES\.has\(type\)\) return "ok";/ ``<br>`` /return "muted";/ ``<br>`` /\{isAdmin && FIDE_TYPES\.has\(list\.type\) && \(/ ``<br>`` /const isAdmin = userRole === "ADMIN" \\|\\| userRole === "SUPER_ADMI… ``<br>`` /disabled=\{resyncing !== null\}/ ``<br>… +9 more |

### `src/components/rating-list/rating-list-tabs.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/rating-list/__tests__/rating-list-tabs-role-gating.test.ts` | – | – | `` /canManage\s*=\|canImport\s*=\|userRole\s*===/ ``<br>`` /\{(canManage\|canImport)[\s\S]*(<Tabs\|bg-chip\|FideImport\|NationalIm… ``<br>`` "RatingListTable" `` |

### `src/components/reports/it1-report.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/lib/__tests__/score-equivalence.test.ts` | JSON.stringify | – | (structural: slices/counts, see file) |

### `src/components/tournament/audit-table.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/audit-starting-order-note.test.tsx` | JSON.stringify | – | `` "audit.startingOrderOverrideFide" ``<br>`` "sortingDisplay.RATING_MAX" ``<br>`` "FIDE_BLITZ" ``<br>`` "audit.startingOrderOverride " ``<br>`` !"startingOrderOverrideFide" ``<br>`` "audit.startingOrderOverrideBoards" ``<br>… +3 more |

### `src/components/tournament/category-config.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/category-config.senior-custom.test.tsx` | – | – | `` /\[customSeniorName,\s*setCustomSeniorName\]\s*=\s*useState\(["']{2… ``<br>`` /\[customSeniorYear,\s*setCustomSeniorYear\]\s*=\s*useState\(["']{2… ``<br>`` /function\s+addCustomSenior\s*\(\s*\)/ ``<br>`` /addItem\s*\(\s*\{[\s\S]*?type:\s*["']AGE_MIN["'][\s\S]*?\}\s*\)/ ``<br>`` /name(?:\s*,\|\s*:\s*name)/ ``<br>`` /maxValue:\s*year/ ``<br>… +12 more |

### `src/components/tournament/check-in-dashboard.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/readonly-gating.test.ts` | – | – | `` /readOnly\?: boolean;/ ``<br>`` /readOnly = false,/ ``<br>`` /if \(!readOnly\) \{\s*cols\.push\(\{\s*id: "actions"/ ``<br>`` /\}, \[boardCount, deleteTeam, getAvgRating, readOnly, t, tc\]\);/ ``<br>`` /\{!readOnly && \(\s*<div className="flex items-center gap-2">\s*<D… ``<br>`` /\{!readOnly && \(\s*<TeamForm/ ``<br>… +30 more |

### `src/components/tournament/convert-type-button.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/convert-type-button.test.ts` | res.ok, JSON.stringify | – | `` /import \{[^}]*allowedConversionTargets[^}]*\} from "@\/lib\/tourna… ``<br>`` !"TARGET_TYPE_KEY" ``<br>`` /allowedConversionTargets\(currentType\)/ ``<br>`` /if \(hasRounds \\|\\| multiStage \\|\\| targets\.length === 0\) return… ``<br>`` !'tt("convertTo"' ``<br>`` /<ArrowLeftRight[^>]*\/>\s*\{tt\("convertType"\)\}/ ``<br>… +17 more |

### `src/components/tournament/delete-tournament-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/delete-tournament-dialog.test.ts` | res.ok, method: | – | `` /const matches = summary !== null && typed === summary\.publicSlug;/ ``<br>`` /<AlertDialogAction\s+variant="destructive"\s+disabled=\{!hasDownlo… ``<br>`` /\{typed\.length > 0 && !matches && \(\s*<p className="text-xs text… ``<br>`` /Loader2/ ``<br>`` /tc\("loading"\)/ ``<br>`` /if \(!open\) return;/ ``<br>… +14 more |

### `src/components/tournament/description-editor.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/readonly-gating.test.ts` | – | – | `` /readOnly\?: boolean;/ ``<br>`` /readOnly = false,/ ``<br>`` /if \(!readOnly\) \{\s*cols\.push\(\{\s*id: "actions"/ ``<br>`` /\}, \[boardCount, deleteTeam, getAvgRating, readOnly, t, tc\]\);/ ``<br>`` /\{!readOnly && \(\s*<div className="flex items-center gap-2">\s*<D… ``<br>`` /\{!readOnly && \(\s*<TeamForm/ ``<br>… +30 more |

### `src/components/tournament/description-tab.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/readonly-gating.test.ts` | – | – | `` /readOnly\?: boolean;/ ``<br>`` /readOnly = false,/ ``<br>`` /if \(!readOnly\) \{\s*cols\.push\(\{\s*id: "actions"/ ``<br>`` /\}, \[boardCount, deleteTeam, getAvgRating, readOnly, t, tc\]\);/ ``<br>`` /\{!readOnly && \(\s*<div className="flex items-center gap-2">\s*<D… ``<br>`` /\{!readOnly && \(\s*<TeamForm/ ``<br>… +30 more |

### `src/components/tournament/event-search-field.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/event-search-field-wiring.test.ts` | – | – | `` !/\/api\/events\?pageSize=200/ ``<br>`` /import\s+\{\s*EventSearchField\s*\}\s+from\s+["']@\/components\/to… ``<br>`` /<EventSearchField[\s\S]*?value=\{values\.eventId/ ``<br>`` /setValue\("eventId",\s*id/ ``<br>`` !/const\s+\[events,\s*setEvents\]\s*=/ ``<br>`` /let\s+cancelled\s*=\s*false/ ``<br>… +14 more |

### `src/components/tournament/import-backup-dialog.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/backup-json-validation-bug.test.ts` | – | – | `` /disabled=\{!file \\|\\| loading \\|\\| !preview \\|\\| !!error\}/ ``<br>`` /disabled=\{!file \\|\\| loading\}/ `` |
| `src/components/tournament/__tests__/import-backup-dialog.test.ts` | fetch( | – | `` /name: data\.tournament\?\.name \?\? "Unknown",/ ``<br>`` /players: data\.players\?\.length \?\? 0,/ ``<br>`` /setError\(tt\("invalidJsonFile"\)\);/ ``<br>`` /setPreview\(null\);/ ``<br>`` /if \(!file\) return;/ ``<br>`` /fetch\("\/api\/tournaments\/import", \{/ ``<br>… +4 more |

### `src/components/tournament/player-form.tsx` (4)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/player-form-banner.test.ts` | – | – | `` 'tc("ratingFrozenForPairing")' ``<br>`` /showFreezeControls/ ``<br>`` /const showFreezeControls = isEdit && \(hasRounds \\|\\| hasFrozenAtS… `` |
| `src/components/tournament/__tests__/player-form-birthdate.test.ts` | – | – | `` !/type="date"/ ``<br>`` /type="text"/ ``<br>`` /register\("birthDate"\)/ ``<br>`` /errors\.birthDate/ `` |
| `src/components/tournament/__tests__/player-form-link-mode.test.ts` | – | – | `` !/\{\s*!isEdit\s*&&/ ``<br>`` 't("linkToRatingList")' ``<br>`` 't("searchRatingList")' ``<br>`` /linkModeHint/ ``<br>`` /initialNameQuery=\{[^}]*editingPlayer/ ``<br>`` /onInsert=\{\s*isEdit\s*\?\s*undefined\s*:\s*handleSearchInsert\s*\}/ ``<br>… +14 more |
| `src/components/tournament/__tests__/player-form-reset-on-open.test.ts` | – | – | `` /\bopen\b/ ``<br>`` /\beditingPlayer\b/ `` |

### `src/components/tournament/player-search-modal.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/player-form-link-mode.test.ts` | – | – | `` !/\{\s*!isEdit\s*&&/ ``<br>`` 't("linkToRatingList")' ``<br>`` 't("searchRatingList")' ``<br>`` /linkModeHint/ ``<br>`` /initialNameQuery=\{[^}]*editingPlayer/ ``<br>`` /onInsert=\{\s*isEdit\s*\?\s*undefined\s*:\s*handleSearchInsert\s*\}/ ``<br>… +14 more |

### `src/components/tournament/prize-config.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/prize-config-behavior.test.ts` | – | – | `` /const nextPlace = prizes\.length > 0 \? Math\.max\(\.\.\.prizes\.m… ``<br>`` /setPrizes\(\[\.\.\.prizes, \{ place: nextPlace, amount: 0 \}\]\);/ ``<br>`` /setPrizes\(prizes\.filter\(\(_, i\) => i !== index\)\);/ ``<br>`` /const updated = \[\.\.\.prizes\];/ ``<br>`` /updated\[index\] = \{ \.\.\.updated\[index\], \[field\]: value \};/ ``<br>`` /onChange=\{\(e\) => updateRow\(idx, "place", parseInt\(e\.target\.… ``<br>… +11 more |

### `src/components/tournament/restore-backup-dialog.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/backup-json-validation-bug.test.ts` | – | – | `` /disabled=\{!file \\|\\| loading \\|\\| !preview \\|\\| !!error\}/ ``<br>`` /disabled=\{!file \\|\\| loading\}/ `` |
| `src/components/tournament/__tests__/restore-backup-dialog.test.ts` | res.ok, JSON.stringify | – | `` /name: data\.tournament\?\.name \?\? "Unknown",/ ``<br>`` /players: data\.players\?\.length \?\? 0,/ ``<br>`` /setError\(null\);/ ``<br>`` /setError\(tt\("invalidJsonFile"\)\);/ ``<br>`` /setPreview\(null\);/ ``<br>`` /\{preview && \(/ ``<br>… +9 more |

### `src/components/tournament/result-submissions-table.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/result-submissions-open-filter.test.ts` | – | – | `` /"OPEN"/ ``<br>`` 't("open")' ``<br>`` "openPairings.length" ``<br>`` "showingOpen" ``<br>`` 't("noOpenResults")' ``<br>`` "!showingOpen && filtered.length === 0" `` |

### `src/components/tournament/split-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/split-dialog.test.ts` | res.ok, JSON.stringify | – | `` /if \(!hasCategories && !hasGroups\) return null;/ ``<br>`` /const \[splitBy, setSplitBy\] = useState<string>\(hasGroups \? "gr… ``<br>`` /\{hasGroups && <SelectItem value="group">\{tt\("playerGroup"\)\}<\… ``<br>`` /\{hasCategories && <SelectItem value="category">\{tt\("categoryCon… ``<br>`` /body: JSON\.stringify\(\{ splitBy \}\)/ ``<br>`` /if \(res\.ok\) \{\s*router\.push\("\/tournaments"\);\s*router\.ref… ``<br>… +3 more |

### `src/components/tournament/stage-builder-model.ts` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/stage-builder-render.test.tsx` | – | – | `` "stages.builder.terminalBadge" ``<br>`` "stages.preset.title" ``<br>`` "stages.suggestion.title" ``<br>`` "tournamentType.SWISS_TEAM" ``<br>`` "tournamentType.KNOCKOUT_TEAM" ``<br>`` !"stages.builder.issuesTitle" ``<br>… +37 more |

### `src/components/tournament/stage-builder.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/stage-builder-render.test.tsx` | – | – | `` "stages.builder.terminalBadge" ``<br>`` "stages.preset.title" ``<br>`` "stages.suggestion.title" ``<br>`` "tournamentType.SWISS_TEAM" ``<br>`` "tournamentType.KNOCKOUT_TEAM" ``<br>`` !"stages.builder.issuesTitle" ``<br>… +37 more |

### `src/components/tournament/stage-config-fields.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/stage-builder-render.test.tsx` | – | – | `` "stages.builder.terminalBadge" ``<br>`` "stages.preset.title" ``<br>`` "stages.suggestion.title" ``<br>`` "tournamentType.SWISS_TEAM" ``<br>`` "tournamentType.KNOCKOUT_TEAM" ``<br>`` !"stages.builder.issuesTitle" ``<br>… +37 more |
| `src/components/tournament/__tests__/stage-config-fields.test.tsx` | – | – | `` "tournament.pairingEngine" ``<br>`` "tournament.acceleration" ``<br>`` "tournament.initialColor" ``<br>`` "stages.builder.groupCount" ``<br>`` "stages.builder.doubleRound" ``<br>`` !"tournament.rrMode" ``<br>… +30 more |

### `src/components/tournament/stage-tabs.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/stage-tabs-render.test.tsx` | – | – | `` !"final" ``<br>`` /data-stage-key="s1"[^>]*aria-current="page"\|aria-current="page"[^>… ``<br>`` "Endstand" ``<br>`` 'class="bg-chip on"' ``<br>`` 'class="bg-chip "' ``<br>`` "bg-primary text-primary-foreground" ``<br>… +21 more |
| `src/lib/stages/__tests__/stage-tabs-model.test.ts` | – | order/slice | `` !/^["']use client["']/ ``<br>`` !/^\s*["']use client["'];?\s*$/m ``<br>`` !"next-intl" ``<br>`` !"next/link" ``<br>`` !"react" ``<br>`` !"@/components/" ``<br>… +19 more |

### `src/components/tournament/stage-transition-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/stage-transition-render.test.tsx` | – | order/slice | `` 'aria-label="stages.stepper.navLabel"' ``<br>`` "<ol" ``<br>`` "stages.stepper.playoffBadge" ``<br>`` "stages.stepper.status.COMPLETED" ``<br>`` "stages.stepper.roundsPlayed" ``<br>`` "stages.stepper.reopen" ``<br>… +68 more |

### `src/components/tournament/team-table.tsx` (3)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/readonly-gating.test.ts` | – | – | `` /readOnly\?: boolean;/ ``<br>`` /readOnly = false,/ ``<br>`` /if \(!readOnly\) \{\s*cols\.push\(\{\s*id: "actions"/ ``<br>`` /\}, \[boardCount, deleteTeam, getAvgRating, readOnly, t, tc\]\);/ ``<br>`` /\{!readOnly && \(\s*<div className="flex items-center gap-2">\s*<D… ``<br>`` /\{!readOnly && \(\s*<TeamForm/ ``<br>… +30 more |
| `src/components/tournament/__tests__/resort-errors.test.ts` | fetch(, method:, JSON.stringify | – | `` "resortActions.post(" ``<br>`` !"fetch(" ``<br>`` "postTeamSort(" ``<br>`` /toast\.error\(/ `` |
| `src/components/tournament/__tests__/starting-order-notice.test.tsx` | JSON.stringify | – | `` !/err\|destructive\|warn\|red\|amber/ ``<br>`` "does not yet follow X" ``<br>`` "<StartingOrderNotice" ``<br>`` "shouldShowStartingOrderNotice(" ``<br>`` !/NotSorted(Notice)?Fide/ `` |

### `src/components/tournament/tiebreak-config.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/tournament/__tests__/tiebreak-config-behavior.test.ts` | – | – | `` /priority: prev\.length \+ 1,/ ``<br>`` /type === "BUCHHOLZ_CUT1" \? \{ cutWorst: 1 \} : undefined/ ``<br>`` /setActive\(\(prev\) => \[[\s\S]*?\]\);\s*setSaved\(false\);/ ``<br>`` /\.filter\(\(c\) => c\.type !== type\)/ ``<br>`` /\.map\(\(c, i\) => \(\{ \.\.\.c, priority: i \+ 1 \}\)\)/ ``<br>`` /if \(!over \\|\\| dragActive\.id === over\.id\) return;/ ``<br>… +21 more |
| `src/i18n/__tests__/tournament-help-keys.test.ts` | – | – | (structural: slices/counts, see file) |

### `src/components/tournament/tournament-hero.tsx` (2)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/nav/__tests__/navbar-integration.test.ts` | – | – | `` 'variant="dashboard"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>`` 'variant="public"' ``<br>`` "Navbar" ``<br>… +39 more |
| `src/components/tournament/__tests__/readonly-gating.test.ts` | – | – | `` /readOnly\?: boolean;/ ``<br>`` /readOnly = false,/ ``<br>`` /if \(!readOnly\) \{\s*cols\.push\(\{\s*id: "actions"/ ``<br>`` /\}, \[boardCount, deleteTeam, getAvgRating, readOnly, t, tc\]\);/ ``<br>`` /\{!readOnly && \(\s*<div className="flex items-center gap-2">\s*<D… ``<br>`` /\{!readOnly && \(\s*<TeamForm/ ``<br>… +30 more |

### `src/components/ui/alert-dialog.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/print/__tests__/print-confirm-dialog.test.ts` | – | – | `` /^["']use client["']/m ``<br>`` /from\s+["']@\/components\/ui\/alert-dialog["']/ ``<br>`` /AlertDialogTitle/ ``<br>`` /AlertDialogDescription/ ``<br>`` /useTranslations\(\s*["']print["']\s*\)/ ``<br>`` /continuePrint/ ``<br>… +22 more |

### `src/components/ui/copyable-code.tsx` (1)

| Test | Fetch-shape tokens | Order / slice | Literal anchors (first 6; `!` = negated) |
|---|---|---|---|
| `src/components/account/__tests__/api-tokens-manager.test.tsx` | method: | – | `` 'id="api-token-name"' ``<br>`` "apiTokens.nameLabel" ``<br>`` 'value="READ"' ``<br>`` 'value="READ_WRITE"' ``<br>`` "apiTokens.scopeLabel" ``<br>`` "apiTokens.destructiveLabel" ``<br>… +50 more |

## DOM pins (static markup characterization)

Written before any code moves; the split must leave every digest unchanged. Shared
helpers in `src/test/dom-pin.ts`: `normalizeReactIds` (React `useId` / Base UI ids
→ stable tokens, because wrapping JSX in a component renumbers them),
`digestRow`, and `pinDateFormatting` (locale-less `toLocale*String` calls pinned to
`en-GB` / UTC). Time is frozen at 2026-06-15T12:00Z; translations echo
`namespace.key` (src/test/setup-intl.ts).

| File | Matrix | Cells (distinct digests) |
|---|---|---|
| `src/components/pairing/__tests__/pairing-views-dom-pin.test.tsx` | `PairingsView`: SWISS, ROUND_ROBIN × rrMode standard / scheveningen / simultaneous / manual, WAM × readOnly × 6 round states (none, paired, in progress, completed, with PENDING placeholders, all rounds done) × 7 prop variants (plain; decorated = canReopenRound + canChangeSortCriterion + scheduleMap + roundLabels + stageRoundBudget; generationSuppressed; stageAction; chess960 TOURNAMENT / ROUND / GAME) | 504 (33) |
| | `PairingsTable` (exported round body): 3 statuses × readOnly × swap handler × WAM groups × chess960 game × scores-before, plus 4 rating displays | 100 (45) |
| | `TeamPairingsView`: SWISS_TEAM, RR_TEAM × readOnly × 6 round states × 7 variants | 168 (51) |
| | `KnockoutView`: KNOCKOUT and KNOCKOUT_TEAM (with its TeamPairingsView result entry, as the page mounts it) × readOnly × 7 scenarios (pre-R1, R1 paired with bye and live game, two-game matches with a RAPID tiebreak round, finished, double elimination with single final, double elimination with bracket reset, chess960 positions) × 6 variants | 168 (31) |
| | Full snapshots: 9 representative cells | |
| `src/components/tournament/__tests__/player-table-dom-pin.test.tsx` | `PlayerTable`: 7 types × hasRounds × readOnly × school × subgroups; plus 7 types × 10 prop variants (empty list, unsorted list → pre-R1 notice, unsorted with international rating, scheveningen, rrSortOrder rating, grouped RR, move targets, event without targets, categories, FIDE mode + JaVaFo) × readOnly × hasRounds. Players: titled active, unrated manually-added, withdrawn, one with a category type. | 112 (23) + 280 (35), 4 full snapshots |
| `src/components/tournament/__tests__/tournament-form-dom-pin.test.tsx` | `TournamentForm`: create 7 types × 9 tabs × readOnly; edit 7 × 9 × readOnly × FIDE NONE / ACTIVE / REVOKED; edit with rounds 7 × 9 × 3 FIDE; 13 data variants (rrMode ×3, KO double/single final, double/bracket reset, manual seeding + 2 games + FIDE_FULL, chess960 GAME, chess960 TOURNAMENT locked, JaVaFo + acceleration + club protection, rated FIDE rapid, self-service open + invite token, school + draft, non-owner) × 7 types × 4 tabs | 126 (43) + 378 (87) + 189 (45) + 364 (78), 4 full snapshots |

The tournament-form tabs are client state with no seam. The test mocks `react` and
answers the one `useState("general")` call with the tab under test (keyed on the
initial value, so it survives the state moving into a hook; no other component in
the tree starts on `"general"`). All nine tabs are reachable; "collaborators"
renders content only in edit mode for an owner who is not read-only, as on the
page. The test also gives the translator a `t.has` (TiebreakConfig needs it).

What static rendering cannot cover (effects and event handlers never run):

- `PairingsView` / `TeamPairingsView` load the selected round in a `useEffect`, so
  inside the view only the chrome renders (round chips, generate / pair-manually /
  checklist buttons, empty states, stage CTA, suppression). The individual round
  table is pinned through the exported `PairingsTable`; the team round body (match
  cards, board results, board-order selects) has no static coverage.
- Every open dialog and sheet: sort warning, unrated lottery, FIDE break-glass,
  colour-swap confirm, delete / reset round, exclusions, forbidden pairs, position
  override, tied-match resolver, PlayerForm, import, move, resort, bulk confirm,
  reset snapshot, subgroup manager, tournament-form break-glass.
- The manual pairing editor (edit mode, drag-and-drop, add-player panel, bye
  picker, checklist panel), the knockout list view, table sorting / filtering /
  column visibility / row selection and the bulk bar.
- Data that nested panels load in effects (rating lists, tiebreak / category /
  schedule / prize / collaborator lists, event search).

Those paths are only covered by the Playwright UI specs below.

## Playwright UI specs that exercise the six components

| Spec | Covers |
|---|---|
| `e2e/tests/ui/add-player-search.spec.ts` | Players page add-player search (PlayerTable toolbar, PlayerForm) |
| `e2e/tests/ui/arbiter-round/settings-ux.spec.ts` | Tournament settings form (TournamentForm), players page, public pairings |
| `e2e/tests/ui/audit.spec.ts` | Edit form and players page actions that write audit entries |
| `e2e/tests/ui/event-hub.spec.ts` | Dashboard pairings / teams of event tournaments |
| `e2e/tests/ui/pairings-sort-warning.spec.ts` | PairingsView generate → sort-warning dialog |
| `e2e/tests/ui/players-bulk-active.spec.ts` | PlayerTable row selection + bulk activate / deactivate |
| `e2e/tests/ui/players-filter.spec.ts` | PlayerTable filter dropdown |
| `e2e/tests/ui/roles/arbiter-read-only.spec.ts` | Read-only views for a foreign arbiter |
| `e2e/tests/ui/roles/ui-landings.spec.ts` | Role landings, /tournaments/new (wizard) |
| `e2e/tests/ui/screenshot-tour.spec.ts` | Every page per role × viewport × locale |
| `e2e/tests/ui/tournament-description.spec.ts` | TournamentForm description tab |
| `e2e/tests/ui/tournaments/multi-stage.spec.ts` | Wizard multi-stage path + stage pairings tabs |
| `e2e/tests/ui/tournaments/trf-missing-data-warning.spec.ts` | TRF export button check (tournament overview) |

How to run them on this machine (the `e2e/run.sh` runner does not work here):

```bash
npm run install-bbp                       # once
npm run dev -- -p 3500                    # in the background; .env points at the seeded throwaway DB
E2E_DRIVER=ui BASE_URL=http://localhost:3500 npx playwright test --config e2e/playwright.config.ts \
  e2e/tests/ui/add-player-search.spec.ts e2e/tests/ui/arbiter-round/settings-ux.spec.ts \
  e2e/tests/ui/audit.spec.ts e2e/tests/ui/event-hub.spec.ts e2e/tests/ui/pairings-sort-warning.spec.ts \
  e2e/tests/ui/players-bulk-active.spec.ts e2e/tests/ui/players-filter.spec.ts \
  e2e/tests/ui/roles/arbiter-read-only.spec.ts e2e/tests/ui/roles/ui-landings.spec.ts \
  e2e/tests/ui/screenshot-tour.spec.ts e2e/tests/ui/tournament-description.spec.ts \
  e2e/tests/ui/tournaments/multi-stage.spec.ts e2e/tests/ui/tournaments/trf-missing-data-warning.spec.ts
```

MinIO and a JDK are not available, so image-upload and JaVaFo specs fail for
environment reasons; screenshot comparisons may fail for font / OS reasons.

### Baseline (before any client code moved)

Run 2026-11-28, 23:13–23:39 UTC, on branch `refactor/client-api-and-components`
after the E0 test-only commits (no production change yet), dev server on port 3500,
4 workers, 1 retry. 57 tests: 44 passed, 12 failed, 1 flaky (26 min). Only the
screenshot-tour cells started after the first production commit of E1; the E1
commits change no render path the tour visits (apiFetch, the stage-pipeline submit
and three dialog handlers), so the table is the pre-refactor baseline.

| Spec | Passed | Failed | Flaky | First error |
|---|---|---|---|---|
| `add-player-search.spec.ts` | 0 | 2 | 0 | `locator.click`: strict mode violation, `getByRole('button', { name: /add player\|spieler hinzufügen/i })` resolved to 2 elements (toolbar button and empty-state button) |
| `arbiter-round/settings-ux.spec.ts` | 5 | 0 | 1 | flaky "item 11 — convert dialog … by keyboard": combobox "Umwandeln in" expected `/K\.O\.-System/`, received "Rundenturnier" (passed on retry) |
| `audit.spec.ts` | 2 | 0 | 0 | – |
| `event-hub.spec.ts` | 11 | 0 | 0 | – |
| `pairings-sort-warning.spec.ts` | 2 | 1 | 0 | "Round Robin (manual) empty state shows dialog": button "Trotzdem fortfahren" not visible (5 s) |
| `players-bulk-active.spec.ts` | 2 | 0 | 0 | – |
| `players-filter.spec.ts` | 3 | 0 | 0 | – |
| `roles/arbiter-read-only.spec.ts` | 0 | 1 | 0 | tab "Aktivität" in the "Tournament sections" tablist: expected count 0, received 1 |
| `roles/ui-landings.spec.ts` | 5 | 0 | 0 | – |
| `screenshot-tour.spec.ts` | 6 | 6 | 0 | all six anonymous tours pass (51/51 pages each); all six admin tours time out waiting for `input#password` (login step) |
| `tournament-description.spec.ts` | 2 | 1 | 0 | "renders sanitized description on public page": `getByTestId('tournament-description')` not visible |
| `tournaments/multi-stage.spec.ts` | 1 | 1 | 0 | "Swiss→KO: wizard preset → …": 90 s timeout waiting for the button "Turnier erstellen" after the preset step |
| `tournaments/trf-missing-data-warning.spec.ts` | 5 | 0 | 0 | – |

After each later step, run the same command and compare per spec: the passed set
must not shrink and no new first error may appear.

After the split (E3, run 2026-11-29 on port 3500): 45 passed, 12 failed — the same
12 tests fail on the pre-split code (`refactor/route-logic`) for the reasons above;
the flaky settings-ux test passed. The `multi-stage` timeout (no "Turnier erstellen"
button after the scoring step) matches the wizard's "Next submits the form" quirk
pinned by the parity specs below.

### Refactor parity specs

`e2e/tests/ui/refactor-parity/` drives the interactive flows static rendering cannot
reach (manual editor, generation gates, result entry, delete / reset, player table,
form, wizard, knockout list view) and asserts both the visible outcome and the
request each flow sends. They pass on the pre-split code and on the split code (38
tests, 3 of them `test.fail()` pinning pre-existing bugs); see
[maintainability-refactoring.md](maintainability-refactoring.md), Issue 5.
