# QA checklist — SUPER_ADMIN-only admin surfaces + user-table permission sweep

Change under test:

- `/admin/system` and `/admin/audit` pages redirect non-SUPER_ADMIN to `/admin/jobs`; the System and Audit-Log tabs are hidden for plain ADMIN.
- Backup-purge trigger button on `/admin/jobs` hidden for plain ADMIN.
- User table affordances (role select, impersonate, reset password, delete) mirror the API matrix via `src/lib/admin/user-management-ui.ts`; the create dialog only offers assignable roles.
- New `/admin/audit` viewer for the `AdminAuditEvent` trail (paginated, 50/page).

Automated coverage: source-level gate tests (`admin-super-admin-surfaces.test.ts`),
pure matrix tests (`user-management-ui.test.ts`, `admin-payload-summary.test.ts`),
route unit tests, `e2e/tests/api/roles/` (25 passing), and the UI QA spec
`e2e/tests/ui/admin/role-surfaces.spec.ts` (axe + screenshots; run via
`./e2e/run.sh --driver ui -- tests/ui/admin/`).

## Matrix (role × page × viewport × locale)

Cells checked below were verified by the automated UI spec on 2026-06-12
(functional assertions at 1280 px in DE with an EN spot-check; full-page
screenshots captured at 375/768/1280 into `test-results/qa-admin/`).
Anonymous/PLAYER/ARBITER redirection is covered by
`admin-layout-role-gate.test.ts`. FR/RO rely on the i18n parity vitest for
key existence; their cells below are visual-only spot checks left open.

### ADMIN (plain)

- [x] `/admin/jobs`: no backup-purge button; DB-backup trigger still present; no System/Audit tabs — DE + EN (automated; screenshots ×3 viewports)
- [x] `/admin/system`: direct URL redirects to `/admin/jobs` (automated)
- [x] `/admin/audit`: direct URL redirects to `/admin/jobs` (automated)
- [x] `/admin/users`: admin-tier row shows static role tag (no select); impersonate/reset/delete disabled; create dialog offers ARBITER/PLAYER only (automated; screenshots ×3 viewports)
- [ ] FR / RO visual spot-check (keys guaranteed by parity vitest)

### SUPER_ADMIN

- [x] `/admin/jobs`: backup-purge button present; System + Audit-Log tabs visible — DE + EN (automated; screenshots ×3 viewports)
- [x] `/admin/system`: page renders DB status, last runs, env-var sections (automated; screenshots ×3 viewports)
- [x] `/admin/users`: role select interactive on non-self rows; changing PLAYER → ARBITER succeeds (automated)
- [x] `/admin/audit`: USER_ROLE_CHANGED row appears with actor/target emails and "PLAYER → ARBITER" details; EN locale shows "Audit log"/"Actor" (automated; screenshots ×3 viewports)
- [ ] FR / RO visual spot-check (keys guaranteed by parity vitest)

## a11y

- [x] axe WCAG 2 A/AA: zero violations on `/admin/jobs`, `/admin/system`, `/admin/users` (incl. open create dialog), `/admin/audit` (automated, gating assertions in the UI spec)
- [x] Fixed during this pass: system-page muted text 4.3:1 → stone-600 (6.2:1); env-var "set" green-700 3.97:1 → green-800 (5.8:1); user-table role selects got `aria-label`s; create-dialog inputs got `htmlFor`/`id` label association
- [ ] Manual keyboard-only walkthrough of the create dialog (focus trap is not implemented — pre-existing)

## Heuristic sweep

- [x] No hardcoded strings (all new labels via `t()`; 14 new keys added to all 31 locale bundles; parity vitest green)
- [x] Audit list paginates (50/page) instead of capping silently
- [x] Empty state on `/admin/audit` (`auditEmpty`)
- [ ] `motion-reduce` not applicable (no animations added)
