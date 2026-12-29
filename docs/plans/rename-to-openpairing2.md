# Rename "Swiss Manager" to "OpenPairing2"

## Context
The name "Swiss Manager" is copyrighted. All user-visible and configuration references must be renamed to "OpenPairing2".

## Files to modify

### 1. Source code (user-visible)
- **`src/app/layout.tsx:17,22`** — `"Swiss Manager"` → `"OpenPairing2"` (page title + Apple web app title)
- **`src/app/manifest.ts:5-6`** — `name: "Swiss Manager"` → `"OpenPairing2"`, `short_name: "SwissManager"` → `"OpenPairing2"`
- **`src/app/offline/page.tsx:7`** — `"Swiss Manager requires…"` → `"OpenPairing2 requires…"`
- **`src/app/public/tournaments/[slugOrId]/layout.tsx:37`** — `"Powered by Swiss Manager"` → `"Powered by OpenPairing2"`
- **`src/lib/email.ts:30`** — `"noreply@swiss-manager.local"` → `"noreply@openpairing2.local"`

### 2. Tests
- **`src/app/__tests__/manifest.test.ts:8,12`** — Update expected values to `"OpenPairing2"`

### 3. Config files
- **`package.json`** (line 2) — `"swiss-manager"` → `"openpairing2"`
- **`package-lock.json`** — Will regenerate automatically after package.json change via `npm install`
- **`docker-compose.yml`** — Rename container, user, password, db name from `swiss_manager` → `openpairing2`
- **`.env`** — Update DATABASE_URL to match new docker-compose credentials

### 4. Documentation
- **`CLAUDE.md`** — Update project description (remove "reimplements swiss-manager.at" reference, update name)
- **`docs/architecture.md`** — Update title and description
- **`src/lib/portal64/mapper.ts:43`** — Update comment

### 5. docs/superpowers plan files
Replace all `swiss_manager` and `swiss-manager` references in path strings:
- **`docs/superpowers/plans/2026-03-26-phase-3-2-manual-pairing.md:61`** — `swiss_manager` → `openpairing2` in path
- **`docs/superpowers/plans/2026-03-26-phase4-standings-tiebreaks.md:251`** — `swiss_manager` → `openpairing2` in path
- **`docs/superpowers/plans/2026-03-27-phase-7-3-advanced-reports.md:3172`** — `swiss-manager` → `openpairing2` and `swiss_manager` → `openpairing2` in paths (2 occurrences on same line)

## Verification
1. `npm run build` — Confirm no broken references
2. `npm test` — All tests pass (especially manifest test)
3. `npm run lint` — No lint errors
4. Visual check: dev server shows "OpenPairing2" in browser tab and public footer
