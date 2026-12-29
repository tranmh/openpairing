# Backup Features Plan

## Context

The app needs two backup mechanisms: (1) nightly full PostgreSQL dumps for disaster recovery, and (2) automatic per-tournament JSON snapshots before critical actions as a safety net for arbiters. The existing JSON backup/restore system (`src/lib/backup.ts`, export/restore routes) provides the foundation for Feature 2.

---

## Feature 1: Nightly Database Dump

### New file: `scripts/db-backup.sh`

Shell script that:
- Runs `pg_dump` via `docker exec openpairing2_db` (no host postgresql-client needed)
- Compresses output with gzip → `openpairing2_YYYYMMDD_HHMMSS.sql.gz`
- Stores in configurable `BACKUP_DIR` (default: `./backups/db/`)
- Deletes dumps older than `BACKUP_RETENTION_DAYS` (default: 30) via `find -mtime`
- Logs output with timestamps
- Crontab example in script header: `0 3 * * * /path/to/scripts/db-backup.sh`

### Modify: `.gitignore`
- Add `/backups/`

---

## Feature 2: Auto-Save JSON Tournament Backup

### Step 1: Prisma Migration

**Modify `prisma/schema.prisma`:**

Add to `Tournament` model:
- `autoBackup Boolean @default(true)`
- `backups TournamentBackup[]` relation

New model:
```
model TournamentBackup {
  id           String   @id @default(cuid())
  trigger      String   // PAIRING_GENERATION, ROUND_DELETION, BULK_PLAYER_IMPORT, TYPE_CONVERSION, MANUAL
  roundNumber  Int?
  data         Json
  createdAt    DateTime @default(now())
  tournament   Tournament @relation(fields: [tournamentId], references: [id], onDelete: Cascade)
  tournamentId String
  @@index([tournamentId])
  @@index([createdAt])
}
```

Run: `npx prisma migrate dev --name add_tournament_backup`

### Step 2: Shared backup builder + auto-backup utility

**Modify `src/lib/backup.ts`:**

- Extract the query + JSON mapping from `src/app/api/tournaments/[id]/export/backup/route.ts` (lines 16–183) into a new `buildBackupJson(tournamentId: string)` function
- Add `createAutoBackup(tournamentId, trigger, roundNumber?)`:
  1. Check `tournament.autoBackup` — return null if false
  2. Call `buildBackupJson(tournamentId)`
  3. `db.tournamentBackup.create(...)` with the JSON data
  4. Wrapped in try/catch — logs errors, never throws (backup failure must not block critical actions)

**Refactor `src/app/api/tournaments/[id]/export/backup/route.ts`:**
- Replace inline query with call to `buildBackupJson()`

### Step 3: Hook into critical API routes

Add `await createAutoBackup(id, trigger, roundNumber)` **before** the main operation in:

| Route | Trigger |
|---|---|
| `src/app/api/tournaments/[id]/rounds/route.ts` POST | `PAIRING_GENERATION` |
| `src/app/api/tournaments/[id]/rounds/[roundNumber]/route.ts` DELETE | `ROUND_DELETION` |
| `src/app/api/tournaments/[id]/players/bulk/route.ts` POST | `BULK_PLAYER_IMPORT` |
| `src/app/api/tournaments/[id]/route.ts` PUT (convertType) | `TYPE_CONVERSION` |

### Step 4: Backup CRUD API routes

**New `src/app/api/tournaments/[id]/backups/route.ts`:**
- `GET` — list backups (id, trigger, roundNumber, createdAt — no data blob)
- `POST` — manual backup creation (bypasses autoBackup toggle)

**New `src/app/api/tournaments/[id]/backups/[backupId]/route.ts`:**
- `GET` — download backup JSON (Content-Disposition attachment)
- `POST` — restore from backup (reuse existing restore logic from `src/app/api/tournaments/[id]/restore/route.ts`)
- `DELETE` — delete a specific backup

### Step 5: Tournament settings update

- **`src/lib/validations/tournament.ts`** — add `autoBackup` to schema
- **`src/lib/validations/tournament-data.ts`** — add `autoBackup` to DB mapping
- **Tournament form component** — add toggle for "Auto-backup before critical actions"

### Step 6: Backups UI (new tab in tournament nav)

**New `src/components/tournament/backup-list.tsx`:**
- Table showing: Timestamp, Round, Trigger reason, Actions (Download, Restore, Delete)
- "Create Backup" button → `POST /api/tournaments/[id]/backups`
- Restore triggers confirmation dialog, then `POST .../backups/[backupId]`
- Uses existing UI components (Button, Card, AlertDialog, Table)

**Modify tournament layout** to add "Backups" tab in navigation.

### Step 7: Auto-purge via cron

**New `src/lib/backup-purge-cron.ts`** (following `dwz-cron.ts` pattern with `croner`):
- Runs nightly at 4:00 AM
- Deletes `TournamentBackup` records where tournament is `COMPLETED` and backup `createdAt` is > 30 days after tournament `dateTo`

Initialize alongside DWZ cron in the app startup.

### Step 8: i18n

Add translation keys to `messages/en.json` and `messages/de.json` for backup-related UI strings.

### Step 9: Tests

**Modify `src/lib/__tests__/backup.test.ts`:**
- Test `buildBackupJson()` produces valid structure
- Test `createAutoBackup()` respects `autoBackup: false`
- Test `createAutoBackup()` catches errors without throwing

---

## Implementation Order

1. Prisma migration (Step 1)
2. `buildBackupJson()` extraction + `createAutoBackup()` utility (Step 2)
3. Hook into critical routes (Step 3)
4. Backup CRUD API routes (Step 4)
5. Tournament settings (Step 5)
6. Backups UI tab (Step 6)
7. Auto-purge cron (Step 7)
8. Nightly DB dump script (Feature 1)
9. i18n (Step 8)
10. Tests (Step 9)

## Verification

- Run `npx prisma migrate dev` — migration applies cleanly
- Run `npm run build` — no type errors
- Create a tournament, generate pairings → verify backup row created in DB
- Visit Backups tab → see auto-backup listed
- Click Download → valid JSON file
- Click Restore → tournament state reverts
- Manual "Create Backup" → works regardless of autoBackup toggle
- Toggle autoBackup off → pairing generation creates no backup
- Run `scripts/db-backup.sh` → dump file created in `backups/db/`
- Run `npm test` — all tests pass
