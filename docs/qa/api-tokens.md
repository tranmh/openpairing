# QA checklist — personal API tokens UI

Plan: `docs/plans/mcp-full-surface.md` §A7 (UI).

Change under test:

- New page `/account/tokens` (`src/app/(dashboard)/account/tokens/page.tsx`) with `ApiTokensManager`: create form (name / scope READ vs READ_WRITE / "allow destructive" checkbox disabled unless READ_WRITE / expiry 30-90-365-never), one-time plaintext dialog (copy button, "shown only once" warning, MCP client config snippet), token table (name, prefix, scope, destructive badge, status pill, created, expires, last used) with revoke-with-confirm, empty state, active-token limit hint. Side panel: MCP config snippet with `<token>` placeholder.
- Entry points: "Manage API tokens" link on `/account/profile` (next to change password) and "API tokens" item in the user menu (`components/nav/user-menu.tsx`).
- Admin: "API tokens" action per row in `/admin/users` (`user-table.tsx`) gated by `canManageTokens` (self always; admin-tier targets need SUPER_ADMIN) → `user-tokens-dialog.tsx` (list + revoke-with-confirm + toast).

Automated coverage:

- Vitest: `src/components/account/__tests__/api-token-display.test.ts` (pure helpers: status/scope mapping, MCP snippet, expiry round-trip), `src/components/account/__tests__/api-tokens-manager.test.tsx` (react-dom/server renders of form, table, snippet + source guards), `src/components/admin/__tests__/user-tokens-dialog.test.ts`, `src/app/(dashboard)/account/tokens/__tests__/page.test.ts`, `src/lib/admin/__tests__/user-management-ui.test.ts` (`canManageTokens` matrix), i18n parity `src/i18n/__tests__/translations.test.ts`.
- Backend: route unit tests + `e2e/tests/api/api-tokens/*`.
- Playwright UI: `e2e/tests/ui/api-tokens/tokens-page.spec.ts` (create → copy dialog → revoke; admin dialog revoke; axe WCAG 2 A/AA gate per surface; full-page screenshots at 375/768/1280 into `test-results/qa-api-tokens/`; no-horizontal-scroll assertion per viewport). Run: `./e2e/run.sh --driver ui -- tests/ui/api-tokens/`.

Status: the UI spec type-checks (`npx tsc -p e2e/tsconfig.json --noEmit`) but has **not been executed yet** (port 3000 was occupied on the authoring machine). Every cell below stays unchecked until the spec has run green and the screenshots were reviewed.

## Matrix (role × page × viewport × locale)

Viewports: 375 / 768 / 1280 px. Locales: DE (default) + EN (hand-authored), `ar` (RTL), `zh` (CJK); the other 27 bundles are key-parity copies covered by the parity vitest.

### Anonymous

- [ ] `/account/tokens` redirects to `/login?next=/account/tokens` (automated)
- [ ] User menu not rendered → no tokens entry

### PLAYER (without claimed profile)

- [ ] `/account/tokens` renders form + empty state — 375 / 768 / 1280 — DE
- [ ] `/account/tokens` — EN / ar / zh
- [ ] Profile page "Manage API tokens" link navigates to `/account/tokens` (automated)
- [ ] User menu shows "API tokens" item

### PLAYER (with claimed profile) / VIEWER

- [ ] Same as PLAYER without profile (page is profile-independent) — 375 / 768 / 1280 — DE / EN / ar / zh

### ARBITER (own data; no tournament scoping on this page)

- [ ] Create READ token → plaintext dialog shows `opk_…` (64 hex), warning, copy button, snippet with real token — 375 / 768 / 1280 (automated)
- [ ] Destructive checkbox disabled for READ, enabled for READ_WRITE, auto-cleared when switching back to READ (automated)
- [ ] Empty name → inline "Please enter a name", `aria-invalid` (automated)
- [ ] Copy token / copy config → sonner toast "Copied to clipboard" (or "Could not copy" without clipboard permission)
- [ ] Dialog cannot be dismissed by clicking the backdrop; "Done" / Esc / × close it; plaintext not shown anywhere afterwards (automated)
- [ ] Table row: name, prefix `opk_xxxxxx…`, scope, destructive badge, status pill "Active", created, expires, "Never used" — 375 (table scrolls inside its frame, no page scroll) / 768 / 1280
- [ ] Revoke → confirm dialog → toast "Token revoked" → pill "Revoked", revoke button gone; persists after reload (automated)
- [ ] 25 active tokens → create button disabled, limit hint in error colour; API 409 surfaces as toast
- [ ] DE / EN / ar (RTL: layout mirrored, token + JSON stay LTR) / zh

### ADMIN

- [ ] `/account/tokens` for own tokens — same cells as ARBITER (DE + EN)
- [ ] `/admin/users`: "API tokens" enabled on own row and ARBITER/PLAYER rows; disabled on other ADMIN / SUPER_ADMIN rows (automated)
- [ ] Tokens dialog lists the target's tokens; loading text; empty state "This user has no API tokens."; revoke → confirm → toast "Token revoked" (automated) — 375 / 768 / 1280
- [ ] While impersonating a user, creating a token fails with the "cannot be created while impersonating" toast

### SUPER_ADMIN

- [ ] `/admin/users`: "API tokens" enabled on every row, including other admins and the bootstrap system admin
- [ ] Tokens dialog for an ADMIN target lists + revokes — 375 / 768 / 1280 — DE / EN

## a11y

- [ ] axe WCAG 2 A/AA: zero violations on `/account/tokens` (empty, one token, open plaintext dialog) and `/admin/users` with the tokens dialog open (automated gate)
- [x] Contrast of status pills (computed from globals.css light tokens): Active `.bg-tag.ok` #eae6dd on #3d6536 = 5.42:1, Expired `.bg-tag.warn` #eae6dd on #7a5818 = 5.21:1, Revoked `.bg-tag.muted` #5e5b53 on #dfd9cb = 4.82:1, Destructive `.bg-tag.err` #eae6dd on #a8341f = 5.31:1 — all ≥ 4.5:1
- [ ] Same check in dark mode (if the dark palette overrides these tokens)
- [ ] Keyboard only: tab through name → scope radios (arrow keys) → checkbox → expiry → create; dialog traps focus (Base UI) and returns focus on close; revoke confirm reachable and Esc cancels
- [ ] Screen reader: scope fieldset has a legend; each radio/checkbox/select has a description (`aria-describedby`); revoke buttons are named "Revoke: <token name>"; admin buttons "API tokens: <user name>"; plaintext warning announced (`role="alert"`)

## Heuristic sweep

- [ ] No hardcoded strings: every label via `t()` (new keys `apiTokens.nameRequired`, `nameTooLong`, `copyToken`, `copyConfig`, `mcpConfigHelpWithToken` in all 31 bundles; parity vitest green)
- [ ] Empty states: own list (`apiTokens.empty`), admin dialog (`admin.tokensEmpty`)
- [ ] Error states: load failure in admin dialog (inline `role="alert"`), create/revoke failures (toast with the API's localized `apiError.*` message)
- [ ] `loading.tsx` / `error.tsx`: none under `account/` (page is a single fast query; falls back to the root error boundary) — acceptable, same as `/account/profile`
- [ ] Mobile overflow: table wrapper `overflow-x: auto`, cells `white-space: nowrap`; snippet `<pre>` scrolls horizontally inside the side panel
- [ ] `motion-reduce`: only the shadcn dialog zoom/fade (inherits global reduced-motion handling)
- [ ] No `alert()` / `confirm()` (source guard tests)
- [ ] Dates: locale-formatted (`Intl.DateTimeFormat`, `dateStyle: "medium"`), full ISO in `title`

## PR

- [ ] Screenshots at 375 / 768 / 1280 attached (from `test-results/qa-api-tokens/`)
- [ ] axe report attached (UI spec output)
- [ ] Matrix above confirmed
