# src/components — UI

Use **shadcn/ui** components from `ui/` as the base. Toast via `sonner` — never `alert()`.

## UI/UX QA harness (every UI-touching task)

Manual smoke is *not* a substitute. Every UI-touching task must include:

1. **Test matrix** — every `(role × page × viewport × locale)` cell as a checkbox.
   - Roles: anonymous, PLAYER (with and without claimed profile), ARBITER (own + not-owner), ADMIN, SUPER_ADMIN. (VIEWER inherits the PLAYER cell until its read-only flow ships.)
   - Viewports ≥ 375 / 768 / 1280 px.
   - Locales: all 31 supported (DE default; see `src/i18n/config.ts`). Spot-check DE + EN (the hand-authored bundles) plus RTL (`ar`) and a CJK locale (`zh`/`ja`); the other locales are key-parity translations covered by the i18n parity test.
2. **a11y automation** — `@axe-core/playwright` with zero WCAG 2 A/AA violations gating merge. WCAG AA contrast (≥ 4.5:1 normal, ≥ 3:1 large) enforced manually for badges/status pills.
3. **Playwright screenshot snapshots** per matrix cell.
4. **i18n key-parity vitest** — `src/i18n/__tests__/translations.test.ts` keeps all 31 locale bundles at key-parity with `en.json` and catches missing keys.
5. **Heuristic sweep**: empty states, `loading.tsx` / `error.tsx` / `not-found.tsx`, `focus-visible`, `aria-current` / `aria-label`, mobile overflow (`overflow-x-auto whitespace-nowrap` vs `flex-wrap`), keyboard navigation, `motion-reduce`, hardcoded strings outside `t()`.
6. **Manual checklist artifact** at `docs/qa/<feature>.md` — every cell as a checkbox.
7. **PR template** requires screenshots at 3 viewports + axe report + matrix confirmation.

## Patterns

- **Forms**: Zod schema + React Hook Form + `@hookform/resolvers`. Schema lives in `src/lib/validations/`.
- **i18n**: client → `useTranslations("namespace")`; server → `await getTranslations("namespace")`.
- **Dates and numbers**: `useFormat()` (`@/i18n/use-format`) in client and non-async components, `await getFormat()` (`@/i18n/get-format`) in server pages; never `toLocaleDateString()` / `toLocaleString()`. `day` / `dayRange` for calendar days, `date` / `dateTime` / `time` for moments.
- **Sweep adjacent surfaces**: when fixing one UX gap (tooltip, help text, empty state, error copy, label), audit sibling fields/components in the same form/tab/family. Don't narrow-scope to the single reported instance.

## Client data access and component structure

- **Requests**: call this app's API through `apiFetch` (`src/lib/client/api-fetch.ts`), never the raw global `fetch`. `client-api/no-raw-fetch` (eslint.config.mjs) is an error in every client file; the definition of a raw call (and of an injected seam: only a `fetch` *parameter*) is `src/lib/client/raw-fetch-seam.mjs`. The one exemption is `// eslint-disable-next-line client-api/no-raw-fetch -- <reason>`, and the file must be added to `src/lib/client/__tests__/raw-fetch-exemptions.json`.
- **Choosing the read modes**: `parse` reads a 2xx body — `"json"` (default) when the caller uses `data`, `"none"` when it doesn't (required for 204/empty bodies), `"lenient"` only where a non-JSON success must become `{}`. `errorBody` reads a non-2xx body — `"lenient"` (default, non-JSON → `{}`), `"strict"` when the caller should land in its `catch` on a non-JSON body, `"skip"` when it ignores the body. Lenient modes also swallow an abort that lands during the body read; aborts and network errors from `fetch` itself always reject.
- **Toasts stay at the call site** with literal i18n keys (`toast.error(r.error || t("failedX"))`) — the i18n tests scan for them, and `apiFetch` has no toasts or i18n.
- **Request modules**: a component's requests live in a `*-api.ts` sibling (`round-api.ts`, `player-table-api.ts`, `form/tournament-submit-request.ts`) whose functions take an optional `fetchImpl` and have unit tests pinning URL, method and JSON body.
- **Pure decisions** go in a `*-logic.ts` sibling (`round-logic.ts`, `player-table-logic.ts`), unit-tested without a DOM.
- **State and handlers** go in `use-*.ts` hooks, moved verbatim: same hook order and dependency arrays, handlers stay plain functions, no new `useCallback` / `useMemo`. Keep a hook's refs private — expose a named function instead.
- **Presentational pieces** are components that call `useTranslations` themselves (never receive `t` as a prop — the namespace scanner can't see it) and keep the variable names of their parent (`t` → `pairing`, `tc` → `common`, …).
- **Splitting a manifest component** (`src/test/read-component-sources.ts`): add every new sibling to its entry in `COMPONENT_SOURCES` in the same commit; the manifest guard fails otherwise. A self-contained module that scan tests read by path goes in `STANDALONE_SIBLINGS`.
- **Pairing views** (`pairing/`): the three views (PairingsView, TeamPairingsView, KnockoutView) share their round state and actions through hooks — `use-round-data.ts` (round list, round on show, cache; generic over the round shape with an adapter), `use-generation-flow.ts` (sort warning → unrated lottery → explained block → "pair manually"), `use-round-lifecycle.ts` (reopen, delete, delete a later round, force-complete; per-view `deletion` options) — and the pieces `round-dialogs.tsx` (blocked dialog + preview + readiness panel) and `chess960-banner.tsx`. A new pairing view composes `useRoundLifecycle` / `useGenerationFlow` / `RoundDialogs` / `Chess960Banner` (and `useRoundData` when it keeps its own rounds) instead of copying their logic; its toasts stay at the call site with literal keys (the hooks take `onSuccess` / `onError` / `onThrow` callbacks). Result entry, the round made by hand and the toolbars stay view-specific (docs/plans/entropy-refactoring-round-2.md, "Issue 4 outcome"). Their behaviour tests live in `pairing/__tests__/view-behaviour/` (shared harness and `fixtures.ts`); their real-click tests (open popups, dialogs, keyboard) in `pairing/__tests__/dom/`.
- **DOM pins are never rebaselined in a refactor** (`*-dom-pin.test.tsx`, their snapshots): a changed digest is a behaviour change.
- **Browser parity**: interactive flows of the split components are pinned by `e2e/tests/ui/refactor-parity/` (visible outcome + the request each flow sends). Run them before and after a refactor of those components.

## Tests (all of `src/`)

- **No new source-text tests.** A test that reads production `.ts` / `.tsx` as text (`readFileSync`, `?raw`, `grep` over `src`, `Component.toString()`, a helper that does) fails `src/test/__tests__/source-text-ratchet.test.ts` unless listed in `src/test/source-text-allowlist.json`, and that list may only shrink. Render the component, call the exported function, or drive the route handler instead.
- **Mocks:** use the factories in `src/test/mocks/` (`intl`, `audit`, `backup`, `notify-admin`) instead of hand-writing those `vi.mock` bodies; `next-intl` and `next-intl/server` are mocked globally by `src/test/setup-intl.ts`.
- **Server pages / layouts:** drive them with `src/test/server-page.ts` (`runPage`, `rendered`, `createDbStub`, `nextNavigationMock`).
- **Stateful client components:** mount them with `src/test/component-harness.ts` (`mountComponent`: state, refs, memos, opt-in effects; a real server render, no DOM — read its header for what it does not simulate) and search the result with `src/test/element-tree.ts`. Never write a private `vi.mock("react", …)` hook store, and never address state by hook index.
- **Two component harnesses — pick by what the test must do:**
  - *No DOM* (`src/test/component-harness.ts`, node environment, the default): the requests a flow sends, the toasts, the state a handler leaves, the markup of a render — driven by calling the handler props found in the element tree. Fast; the pairing views' `view-behaviour/` suites. Use it for logic-heavy flows and for every type × variant matrix.
  - *DOM* (`src/test/dom/`, happy-dom + Testing Library + user-event): what needs a real browser-like event — the inside of an open Select / Dialog / AlertDialog (Base UI portals them into the body), focus and its return, the keyboard (Enter, arrows, Escape), `confirm()`, and a child component's own state across renders (a dialog's ticks or picks, a list's order). The harness above cannot reach these.
  - DOM tests opt in per file: first line `// @vitest-environment happy-dom` (vitest.config.ts stays node), files named `*.dom.test.tsx` in a `__tests__/dom/` folder, the three module mocks from `src/test/dom/mocks.ts` (`sonnerModule`, `navigationModule`, `intlModule`), then `renderDom(<Component … />)` from `@/test/dom` (with `rowOf`, `chooseOption`, `findDialog`, `dialogClosed`, `stackRows`, `screen`, `within`, `waitFor`, the `toast` / `router` spies). Requests through `fakeApi()` of `src/test/fake-api.ts` (shared with the no-DOM suites); wait with `waitFor`, never sleeps. The translator shows `namespace.key` plus params as JSON — query by key, never by copy. Importing `@/test/dom` resets the toast / router spies BEFORE each test, and AFTER each test unmounts, unstubs the globals (`fakeApi`, `stubConfirm`) and restores `vi.spyOn`s; for the whole file `fetch` is a guard that rejects any request made with no `fakeApi()` in place (a promise chain that outlived its test never reaches the network). The harness's own test is `src/test/__tests__/dom/harness.dom.test.tsx`.
  - happy-dom limits: no layout (every rect is zero — `stackRows` stubs a vertical list so dnd-kit's keyboard sorting works); pointer dragging (dnd-kit's PointerSensor) and real CSS (visibility, overflow, media queries) stay e2e. No polyfill was needed for Base UI.
  - Prove a new DOM test non-vacuous once: break the production line it guards on a copy, see it fail, restore from the copy.

## Site header nav (`nav/`)

- **One list per header** in `nav/nav-links.ts`: `dashboardLinks` (filtered per role by `getDashboardLinks`) and `publicLinks`. Each link declares `group: "primary" | "more"`. `navbar.tsx` renders `primary` links inline and `more` links in the "More" dropdown (`more-menu.tsx`, Base UI menu via `ui/dropdown-menu`); the hamburger sheet (`mobile-nav.tsx`) always lists every link flat. Never build a second list for mobile or for the dropdown.
- **Adding a link**: add it to the list with a `group`, label key in all 31 bundles (or a dotted key reusing an existing label), role gating via `managerOnly` / `adminOnly` (no inline role strings). `primary` is for the work entry points (dashboard: tournaments, events, rating lists, admin; public: clubs, players, rankings, help); directory/analytics/stats and help on the dashboard go to `more`. A new `primary` link — or a longer label — changes the row width: re-measure.
- **Thresholds** (`nav/inline-nav.ts`): the inline row and the hamburger swap by a pure-CSS container query on the header, one threshold per tier (`public`, `publicSignedIn`, `dashboardPlayer`, `dashboardManager`, `dashboardAdmin`) plus per-locale overrides for measured outliers. Threshold = widest single-line row (content box, 30-char user name) across the locales it covers + ~3 %, rounded up to 10 px, floored at `INLINE_NAV_FLOOR` (tablets keep the hamburger) and ≤ 1200 so laptops (1280 px) get the inline row. Measure in the browser at a wide viewport: sum the visible header children's widths + the 22 px gaps for every locale × tier; spell any new threshold out in `INLINE_NAV_CLASSES` (Tailwind needs literals; the unit test pins it). `e2e/tests/ui/layout/no-horizontal-overflow.spec.ts` (header matrix, "More" menu, hamburger parity) fails when a row wraps, overflows or loses a link.

## Area layout

- `ui/` — shadcn/ui base components (Button, Dialog, Input, …)
- `tournament/` — tournament management forms + tables
- `pairing/`, `reports/`, `public/`, `rating-list/`, `kiosk/`, `nav/`, `print/`, `landing/`, `event/`, `arbiter/`, `admin/`, `account/`, `profile/`, `board-grid/`, `dwz/` — domain UI
