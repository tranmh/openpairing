# QA checklist — help page MCP section (`/help/dev#mcp`)

Change under test:

- New section `mcp` (🔌, first entry of the "For Developers" group) on the public `/help/dev` page with six items: what the MCP server offers, JSON config for HTTP clients, Claude Code CLI, stdio clients via `mcp-remote`, personal API token (link to `/account/tokens`), token in Claude Code / stdio. Five items carry a copyable LTR code block; `{origin}` is substituted server-side with `getServerBaseUrl()` (production: `https://openpairing.org`).
- Snippets live once in `src/app/help/mcp-snippets.ts` and are shared by all 31 locales.
- `CopyableCode` moved from `components/account/` to `components/ui/copyable-code.tsx` (namespace `copyable`: `copy`, `copied`, `copyFailed`, `copyNamed`); the account token page uses the shared component.
- Help item paragraphs now wrap long unbreakable tokens (`overflow-wrap: anywhere`), which also fixes a pre-existing 375 px page overflow from the kiosk "URL parameters" item.

Automated coverage:

- Vitest: `src/app/help/__tests__/mcp-section.test.tsx` (section in every locale, server-side origin substitution, JSON snippets parse, `/account/tokens` link, profile counts match `selectTools()`), `content-parity.test.ts` (code + link targets byte-identical in all locales), `src/components/account/__tests__/api-tokens-manager.test.tsx`, i18n parity `src/i18n/__tests__/translations.test.ts`.
- Playwright UI: `e2e/tests/ui/help/help-mcp.spec.ts` — per locale DE / EN / ar / ja: six code blocks with resolved origin, LTR code, token link, axe WCAG 2 A/AA on `#mcp` (site header excluded), no page overflow at 375 / 768 / 1280 px, long command scrolls inside its block, section screenshots in `test-results/qa-help-mcp/`; clipboard copy test (EN). Run: `./e2e/run.sh --driver ui -- tests/ui/help/`.

Status: the UI spec ran green on 2026-11-08 against `next dev` (5 passed); the section screenshots (DE / EN / ar / ja × 375 / 768 / 1280) are under `test-results/qa-help-mcp/`.

## Matrix (role × page × viewport × locale)

The page is public and role-independent (no session-dependent content in the section).

- [x] anonymous — `/help/dev#mcp` — 375 / 768 / 1280 — DE / EN / ar / ja (automated)
- [ ] PLAYER, ARBITER, ADMIN, SUPER_ADMIN — same page, same content (spot-check one role, DE, 1280)
- [ ] Token link: anonymous → `/login?next=/account/tokens`; signed-in → token page

## Heuristic sweep

- [ ] Copy buttons: distinct accessible names (`Copy: <item title>`), keyboard reachable, focus ring visible
- [ ] Code blocks focusable (`tabIndex=0`) and horizontally scrollable at 375 px
- [ ] RTL (`ar`): prose right-to-left, code blocks left-to-right
- [ ] Copied / failed toasts translated (DE / EN / ar / ja)
- [ ] TOC entry "🔌 KI-Assistenten (MCP)" / "AI assistants (MCP)" jumps to the section
