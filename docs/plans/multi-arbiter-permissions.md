# Multi-Arbiter Permission System

## Context

Currently, only the tournament creator (+ ADMINs) can manage a tournament. In real chess tournaments, the chief arbiter delegates work to deputy arbiters. This feature adds the ability for the main arbiter to invite other arbiters as collaborators with scoped permissions.

## Design Decisions

1. **Two permission levels** (not three): FULL and OPERATIONS. A read-only collaborator level is unnecessary since tournaments are already publicly viewable.
2. **Direct add by search** (no acceptance flow): Main arbiter searches for existing ARBITER users by email or name. No invitation tokens needed. The invited user must already have an ARBITER account.
3. **Only the owner manages collaborators**: FULL collaborators cannot add/remove other collaborators (prevents privilege escalation).
4. **Tournament deletion**: Only OWNER + ADMIN, never collaborators (even FULL).

## Permission Classification

**CONFIGURATION (requires OWNER or FULL):**
- Tournament settings (PUT/DELETE `[id]/route.ts`)
- Tiebreaks, categories, prizes, report layouts, schedule, forbidden pairs
- Publishing, copy, split, restore

**OPERATIONS (requires any permission — OWNER, FULL, or OPERATIONS):**
- Rounds: create, edit status, delete, regenerate pairings
- Players: add, edit, remove, bulk ops, re-sort, update ratings
- Teams: add, edit, remove, sort, members
- Registrations: list, approve/reject, bulk approve
- Check-ins, result submissions, standings, exports

**OWNER-ONLY:**
- Collaborator management (add/remove/change permissions)
- Tournament deletion

## Schema Changes (`prisma/schema.prisma`)

```prisma
enum CollaboratorPermission {
  FULL
  OPERATIONS
}

model TournamentCollaborator {
  id           String                  @id @default(cuid())
  permission   CollaboratorPermission
  createdAt    DateTime                @default(now())
  tournament   Tournament @relation(fields: [tournamentId], references: [id], onDelete: Cascade)
  tournamentId String
  user         User       @relation(fields: [userId], references: [id], onDelete: Cascade)
  userId       String

  @@unique([tournamentId, userId])
  @@index([userId])
  @@index([tournamentId])
}
```

Add reverse relations on User (`collaborations`) and Tournament (`collaborators`).

## Auth Changes (`src/lib/auth-helpers.ts`)

- `requireTournamentAccess` now returns `{ session, tournament, permission }` where permission is `"OWNER" | "FULL" | "OPERATIONS"`.
- Internally: after ownership check fails, queries `TournamentCollaborator` table.
- New helper `requireConfigPermission(permission)` — returns 403 if `permission === "OPERATIONS"`.
- New helper `requireOwnerPermission(permission)` — returns 403 if not `"OWNER"`.

## New API Routes

- `GET /api/tournaments/[id]/collaborators/` — List collaborators (any collaborator or owner)
- `POST /api/tournaments/[id]/collaborators/` — Add collaborator (OWNER only)
- `PUT/DELETE /api/tournaments/[id]/collaborators/[collaboratorId]/` — Update permission or remove (OWNER only; self-removal allowed)
- `GET /api/users/search?q=...` — Search ARBITER users by name or email (for the add-collaborator UI, scoped to ARBITER role only)

## Dashboard Changes (`src/app/(dashboard)/tournaments/page.tsx`)

Query becomes OR: `{ createdById: userId }` OR `{ collaborators: { some: { userId } } }`. Show badge on cards: "Owner", "Full Access", or "Operations".

## Route Guards (~12 config route files)

Add two lines after existing `requireTournamentAccess` call:
```ts
const configError = requireConfigPermission(authResult.permission);
if (configError) return configError;
```

Operations routes need zero changes.

## UI

1. **Collaborators section** in tournament settings — table + add form with user search (by name or email) + permission dropdown
2. **Permission badges** on dashboard tournament cards
3. **Conditional navigation** — hide config tabs for OPERATIONS collaborators (UX polish, server guards are the real security)

## Implementation Order

1. Schema migration + `prisma generate`
2. Auth helpers update + tests
3. Collaborator API routes + tests
4. Guard configuration routes
5. Dashboard query update
6. Collaborator management UI
7. Permission-aware navigation

## Verification

- Unit tests for `checkTournamentPermission` covering: owner, admin, FULL collaborator, OPERATIONS collaborator, non-collaborator, viewer
- Test that OPERATIONS collaborator gets 403 on config routes but 200 on operations routes
- Test collaborator CRUD (add, update permission, remove, self-remove)
- Manual: create tournament, add collaborator, verify dashboard shows it, verify permission restrictions in UI
