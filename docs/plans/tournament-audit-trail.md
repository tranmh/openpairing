# Tournament Audit Trail

## Context

Today, tournament-scoped state can be mutated through ~50 API routes (players, teams, rounds, pairings, results, config, prizes, schedules, collaborators, registrations, check-ins, disputes, backups, lifecycle). When something looks wrong — a result was overwritten, a player was withdrawn, a pairing was edited by hand — there is no way to reconstruct who did what and when. Disputes default to "your word against mine."

A minimal `TournamentAuditEvent` model and `logAudit()` helper already exist (`prisma/schema.prisma:968`, `src/lib/audit.ts`) but cover only **3 event types** — rating sync, manual rating edit, and starting-rank regeneration. The model itself is sound (append-only, indexed, cascade-deleted with the tournament), but the `actorUserId` is non-null and the payload schema is ad-hoc per type, so it cannot represent system/cron actions, public-portal players, or a uniform before/after diff.

**Goal:** every meaningful tournament mutation produces a structured, severity-tagged audit row with a uniform before/after diff, viewable by owner/collaborators in a new "Activity" tab and by the public in a redacted feed.

**Per user:**
- **Tiered severity** (INFO / NOTICE / CRITICAL) so the UI can default to NOTICE+ and visually flag critical actions.
- **Before/after diff** payload depth.
- **Owner/collab full view + filtered public view.**
- **Record system/cron actions, record public-portal player actions, preserve audit across tournament reset, hard-delete with tournament.**

## Design

### 1. Schema evolution (`prisma/schema.prisma`)

Evolve `TournamentAuditEvent` and `AuditEventType`. One migration named `audit_trail_v2`.

```prisma
enum AuditSeverity { INFO NOTICE CRITICAL }
enum AuditActorKind { USER SYSTEM PORTAL_PLAYER }

enum AuditEventType {
  // --- Tournament lifecycle (CRITICAL) ---
  TOURNAMENT_CREATED
  TOURNAMENT_SETTINGS_UPDATED
  TOURNAMENT_STATUS_CHANGED
  TOURNAMENT_RESET
  TOURNAMENT_RESTORED
  TOURNAMENT_SPLIT
  TOURNAMENT_COPIED
  TOURNAMENT_DELETED          // emitted just before cascade
  // --- Players (NOTICE; CRITICAL when withdrawn/forfeited mid-event) ---
  PLAYER_ADDED  PLAYER_UPDATED  PLAYER_REMOVED
  PLAYER_BULK_ACTIVE_TOGGLED
  PLAYER_WITHDRAWN  PLAYER_REINSTATED
  STARTING_RANK_REGENERATED
  RATING_UPDATED_VIA_LIST  RATING_UPDATED_MANUALLY
  // --- Registrations & check-in (INFO mostly) ---
  REGISTRATION_CREATED  REGISTRATION_APPROVED  REGISTRATION_REJECTED  REGISTRATION_DELETED
  CHECKIN_RECORDED  CHECKIN_REMOVED  CHECKIN_MARKED_ABSENT
  // --- Teams (NOTICE) ---
  TEAM_ADDED  TEAM_UPDATED  TEAM_REMOVED
  TEAM_MEMBER_ADDED  TEAM_MEMBER_REMOVED
  // --- Rounds & pairings (CRITICAL for manual/regenerate, NOTICE for routine) ---
  ROUND_GENERATED  ROUND_DELETED
  ROUND_REGENERATED            // CRITICAL
  PAIRING_EDITED_MANUALLY      // CRITICAL
  FORBIDDEN_PAIR_ADDED  FORBIDDEN_PAIR_REMOVED
  BYE_ASSIGNED
  // --- Results (CRITICAL when overriding a confirmed result) ---
  RESULT_ENTERED  RESULT_OVERRIDDEN  RESULT_SUBMISSION_DECIDED
  DISPUTE_OPENED  DISPUTE_RESOLVED
  // --- Config (NOTICE) ---
  TIEBREAK_CONFIG_UPDATED  CATEGORY_CONFIG_UPDATED  PRIZE_CONFIG_UPDATED
  REPORT_LAYOUT_UPDATED  SCHEDULE_UPDATED  DESCRIPTION_UPDATED
  // --- Collaborators (CRITICAL) ---
  COLLABORATOR_ADDED  COLLABORATOR_REMOVED  COLLABORATOR_PERMISSION_CHANGED
  // --- Backups (NOTICE) ---
  BACKUP_CREATED  BACKUP_RESTORED  BACKUP_PURGED
  // --- System / cron (INFO) ---
  SYSTEM_DWZ_SYNC  SYSTEM_AUTO_BACKUP  SYSTEM_REMINDER_SENT  SYSTEM_MAGIC_LINK_ISSUED
}

model TournamentAuditEvent {
  id           String          @id @default(cuid())
  tournamentId String
  tournament   Tournament      @relation(fields: [tournamentId], references: [id], onDelete: Cascade)

  type         AuditEventType
  severity     AuditSeverity   @default(NOTICE)

  actorKind    AuditActorKind  @default(USER)
  actorUserId  String?                                    // nullable: SYSTEM / PORTAL_PLAYER carry no User row
  actor        User?           @relation(fields: [actorUserId], references: [id])
  actorLabel   String?                                    // e.g. "DWZ cron", sha256-prefix of portal email

  entityType   String?                                    // "player" | "round" | "pairing" | ...
  entityId     String?                                    // free-form; supports composite keys via "round:7,board:3"

  payload      Json                                       // { before?: object, after?: object, meta?: object }

  createdAt    DateTime        @default(now())

  @@index([tournamentId, createdAt])
  @@index([tournamentId, severity, createdAt])
  @@index([tournamentId, entityType, entityId])
  @@index([type])
}
```

**Migration impact (production-DB):**
- Existing 3 event-type rows survive (matching enum values are preserved).
- New columns are nullable / have defaults → no rewrite of existing rows.
- Adding three indexes on a table that is currently small is non-blocking; if the table is already large in some deployments, use `CREATE INDEX CONCURRENTLY` in a follow-up SQL migration.
- Lock duration: brief metadata locks only.
- Rollback: down-migration drops new columns/indexes; the 3 legacy event types remain readable.

### 2. Audit core (`src/lib/audit/`)

Split the existing `src/lib/audit.ts` into a small module:

- `src/lib/audit/log.ts` — evolved `logAudit({ tournamentId, actor, type, entity?, before?, after?, meta? }, tx?)`. Looks up `severity` from the registry (below) so callers don't repeat themselves; computes `payload = { before: pickChanged(before, after), after: pickChanged(after, before), meta }`.
- `src/lib/audit/registry.ts` — single source of truth: `Record<AuditEventType, { severity, publicVisible, redactFields?: string[], i18nKey: string }>`. The UI and public API both read from this.
- `src/lib/audit/diff.ts` — pure `pickChanged(a, b)` and `diffArrays(a, b, key)` helpers. Tested in isolation.
- `src/lib/audit/actor.ts` — `userActor(session)`, `systemActor(jobName)`, `portalActor(emailHash)` factories returning a uniform `Actor` discriminated union. Removes ad-hoc `session.user.id` plumbing per route.
- `src/lib/audit/redact.ts` — `redactForPublic(event)`: drops `actorUserId`/`actorLabel`, replaces with role label ("Arbiter", "System", "Player"); strips fields listed in `redactFields`.

Backwards compatibility: keep the existing exported `logAudit` signature working by accepting the legacy shape and translating; tests in `src/lib/__tests__/audit.test.ts` continue to pass.

### 3. Route instrumentation

Phased instrumentation; each phase is a self-contained PR-sized change.

**Phase A — Lifecycle & high-stakes (CRITICAL events):**
- `src/app/api/tournaments/[id]/route.ts` (PUT settings, DELETE)
- `src/app/api/tournaments/[id]/reset/route.ts`, `restore/route.ts`, `copy/route.ts`, `split/route.ts`
- `src/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route.ts`
- `src/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/route.ts` (manual pairing edits)
- `src/app/api/tournaments/[id]/result-submissions/[submissionId]/route.ts`
- `src/app/api/tournaments/[id]/disputes/[disputeId]/route.ts`
- `src/app/api/tournaments/[id]/collaborators/**`

**Phase B — Players, teams, rounds, registrations, check-in (NOTICE):**
- `players/route.ts`, `players/[playerId]/route.ts`, `players/bulk/**`, `players/bulk-active/route.ts`
- `teams/**`
- `rounds/route.ts` (POST), `rounds/[roundNumber]/route.ts` (DELETE)
- `registrations/**`, `check-ins/**`
- `forbidden-pairs/**`, `wam-groups/**`

**Phase C — Config & cosmetic (NOTICE/INFO):**
- `tiebreaks/route.ts`, `categories/route.ts`, `prizes/**`, `report-layouts/**`, `schedule/route.ts`, `description/upload/route.ts`

**Phase D — Public-portal mutations (PORTAL_PLAYER actor):**
- `src/app/api/public/tournaments/[slugOrId]/disputes/route.ts`
- `src/app/api/public/tournaments/[slugOrId]/results/confirm/route.ts`
- `src/app/api/public/tournaments/[slugOrId]/results/dispute/route.ts`

  Actor identity: derive from the magic-link token already validated by `getPortalEmail()`; store sha256-prefix of the email in `actorLabel` (no PII at rest).

**Phase E — System actors:**
- `src/lib/rating-lists/dwz-cron.ts` → `SYSTEM_DWZ_SYNC`
- `src/lib/backup.ts` (auto-backup paths) → `SYSTEM_AUTO_BACKUP`
- `src/lib/notify/daily-summary-cron.ts` → `SYSTEM_REMINDER_SENT`
- magic-link issuance → `SYSTEM_MAGIC_LINK_ISSUED`

  These run outside an HTTP request, so they call `logAudit` with `systemActor("dwz-cron")` etc.

**Pattern — every mutation:**
```ts
const before = await tx.player.findUnique({ where: { id }, select: AUDIT_PLAYER_FIELDS });
const after  = await tx.player.update({ where: { id }, data, select: AUDIT_PLAYER_FIELDS });
await logAudit({
  tournamentId, actor: userActor(session),
  type: "PLAYER_UPDATED",
  entity: { type: "player", id },
  before, after,
}, tx);
```
The `AUDIT_*_FIELDS` constants live next to each entity (`src/lib/audit/fields/player.ts`, etc.) so we never accidentally store transient/computed fields.

### 4. Read API

- `GET /api/tournaments/[id]/audit` — owner/collab only (`requireTournamentAccess`). Query params: `severity`, `entityType`, `entityId`, `actorUserId`, `from`, `to`, `cursor`, `limit≤100`. Cursor-based pagination on `(createdAt, id)` desc. Mandatory pagination per the project's "no silent truncation" rule.
- `GET /api/public/tournaments/[slugOrId]/audit` — public, returns only events with `publicVisible: true` from the registry, run through `redactForPublic()`. Same cursor-pagination shape.

Both responses return `{ items, nextCursor, registry }` where `registry` is a small map of `{ type → { severity, i18nKey } }` for the requested types so the client can render labels without a second round-trip.

### 5. UI

**New "Activity" tab** at `src/app/(dashboard)/tournaments/[id]/activity/page.tsx`:
- Add `{ labelKey: "activity", path: "/activity" }` to `src/components/nav/tournament-tabs.ts` (after "reports", gated by any permission — viewable by all collaborators including OPERATIONS).
- Server component that hydrates a client `AuditTable` (`src/components/tournament/audit-table.tsx`).
- Filters: severity (default NOTICE+CRITICAL), date range, actor (user picker + System + Portal), entity type, free-text search on entity id.
- Row UI: severity dot (gray/amber/red) · timestamp · actor (avatar+name / "System: dwz-cron" / "Player ••••@a.b") · localized event sentence · expandable diff panel showing field-by-field `old → new`.
- Empty state, loading skeleton, error boundary, axe a11y check, role × viewport × locale snapshot per `feedback_uiux_qa_must_be_explicit`.
- "Export CSV" action (owner-only).

**Public**: a collapsed "Recent activity" section on `src/app/public/tournaments/[slugOrId]/page.tsx` showing the last 10 publicVisible events; deep-link to a full `/public/tournaments/[slugOrId]/activity` page with cursor pagination.

### 6. i18n (`messages/de.json`, `messages/en.json`)

- New top-level keys: `audit.title`, `audit.filters.*`, `audit.empty`, `audit.severity.{info,notice,critical}`, `audit.actor.{user,system,portalPlayer}`, `audit.fields.{old,new}`, `audit.exportCsv`.
- One sentence template per `AuditEventType` under `auditEvents.<TYPE>` with ICU placeholders, e.g. `"auditEvents.PAIRING_EDITED_MANUALLY": "{actor} edited the pairing on board {board} of round {round}"`.
- New `tournamentNav.activity` label.

### 7. Lifecycle behavior

- **Reset**: `reset/route.ts` calls `logAudit({ type: "TOURNAMENT_RESET", before: { roundCount, playerCount, ... }, after: null })` *before* wiping; existing rows are kept (no cascade), preserving the full pre-reset history.
- **Delete**: existing `onDelete: Cascade` removes audit rows along with the tournament. We add an explicit `TOURNAMENT_DELETED` row that is written but immediately cascaded — used only if the deletion is reverted by restore.
- **Restore**: `restore/route.ts` logs `TOURNAMENT_RESTORED` with `meta.backupId`.
- **Backup**: `BACKUP_CREATED` includes manual vs auto in `meta.trigger`.

### 8. Tests

- **Unit (`vitest`)**: `diff.ts` (changed-field selection, array-by-key diff), `redact.ts` (no PII leaks), `registry.ts` (every `AuditEventType` has an entry — exhaustiveness test using TypeScript's `satisfies`), `actor.ts` factories.
- **Per-route integration tests**: at least one route per domain asserting (a) audit row exists, (b) severity is correct, (c) before/after captures expected fields, (d) audit row is in the same transaction (rolling back the mutation also rolls back the audit row — assert via a forced failure).
- **API tests**: pagination cursor stability, filter correctness, permission gating (OPERATIONS sees audit; player magic-link cannot hit the dashboard endpoint).
- **Public-feed redaction test**: a CRITICAL event with `publicVisible: false` does NOT appear; a `publicVisible: true` event has actor identity stripped.
- **E2E (`e2e/tests/ui/audit.spec.ts`)**: arbiter performs three actions (edit settings, override result, regenerate round) and sees three rows of correct severity in the Activity tab; switching locale flips event sentences; CSV export downloads.
- **Real-world fixture**: capture a backup of a finished tournament from staging; replay through the new instrumented routes and assert the audit row count + severity histogram match a checked-in snapshot.

## Critical files

- `prisma/schema.prisma:276` (enum), `:968` (model)
- `src/lib/audit.ts` → split into `src/lib/audit/{log,registry,diff,actor,redact,fields/*}.ts`
- `src/app/api/tournaments/[id]/**` (~40 routes — see Phase A–C)
- `src/app/api/public/tournaments/[slugOrId]/{disputes,results}/**` (Phase D)
- `src/lib/{rating-lists/dwz-cron,backup,notify/daily-summary-cron}.ts` (Phase E)
- `src/app/api/tournaments/[id]/audit/route.ts` (new)
- `src/app/api/public/tournaments/[slugOrId]/audit/route.ts` (new)
- `src/app/(dashboard)/tournaments/[id]/activity/page.tsx` (new)
- `src/components/tournament/audit-table.tsx` (new)
- `src/components/nav/tournament-tabs.ts:19` (add tab)
- `src/app/public/tournaments/[slugOrId]/page.tsx` (recent-activity section)
- `messages/{de,en}.json` (audit + auditEvents keys)

## Verification

1. `npx prisma migrate dev --name audit_trail_v2 && npx prisma generate` — schema applies, client regenerates.
2. `npm test` — all unit tests green, including new `audit/*` and per-route audit assertions.
3. `npm run lint` and `tsc --noEmit` clean.
4. `npm run dev` — perform 5 actions as an ARBITER (edit settings, add player, override result, regenerate round, add collaborator), open `/tournaments/<id>/activity`, confirm 5 rows with correct severity/diff/actor.
5. Switch locale to DE — event sentences localize.
6. Open `/public/tournaments/<slug>` — recent activity shows publicVisible events only, no actor names.
7. Trigger DWZ cron locally → `SYSTEM_DWZ_SYNC` row appears with `actorKind=SYSTEM`.
8. Submit a portal-player dispute via magic link → row with `actorKind=PORTAL_PLAYER`, `actorLabel` is a hash prefix.
9. Reset the tournament → pre-reset history persists; one new `TOURNAMENT_RESET` row visible at the top.
10. Delete the tournament → audit rows cascade away (verify via psql).
11. `npm run test:e2e:ui -- audit.spec.ts` — Playwright suite green.
