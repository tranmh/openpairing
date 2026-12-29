-- Team leagues, Phase 3 review fixes (docs/plans/team-leagues.md, findings 9
-- and 21 of the Phase 3 review): at most one open postponement request per
-- match, held by the database; and the status CLOSED of a request whose
-- match was decided (played) while it waited.
--
-- What survives: every row of every table, every existing column and value —
--   except the status of an open request that is not the newest open request
--   of its match (see the dedupe below).
-- What changes:
--   PostponementStatus: a new value CLOSED (additive; no row has it yet).
--   PostponementRequest: dedupe — of several open requests (REQUESTED,
--     CONSENTED, DECLINED) of one match, the newest (createdAt, then id) stays
--     open; every older one becomes WITHDRAWN with decidedAt = now(). The
--     routes refused a second open request (POSTPONEMENT_OPEN_REQUEST) under
--     the match's round lock, so a duplicate needs a race of the check; the
--     tables are branch-only (Phase 3, not deployed): no row is expected to
--     change.
--   A partial unique index on ("teamPairingId") WHERE the status is open.
--   Not expressible in the Prisma schema (no partial indexes): like the
--   RatingListEntry keys (20260425151452) it lives in SQL only; the schema's
--   PostponementRequest comment names it.
-- Locks: ALTER TYPE … ADD VALUE takes a short ACCESS EXCLUSIVE on the type
--   (catalog only). The UPDATE row-locks the duplicates (none expected).
--   CREATE UNIQUE INDEX (not CONCURRENTLY: a migration runs in a transaction)
--   takes SHARE on PostponementRequest for the build — a branch-only table
--   with a handful of rows per division: milliseconds.
-- Rollback: DROP INDEX "PostponementRequest_open_per_match_key"; a CLOSED
--   request is set back with UPDATE "PostponementRequest" SET status =
--   'WITHDRAWN' WHERE status = 'CLOSED'; the enum value stays (PostgreSQL
--   cannot drop one; unused it is harmless). Then
--   `npx prisma migrate resolve --rolled-back 20261220160000_team_leagues_postponement_open_unique`.
--   The dedupe is not undone (the withdrawn duplicates stay withdrawn).

-- AlterEnum
ALTER TYPE "PostponementStatus" ADD VALUE IF NOT EXISTS 'CLOSED';

-- Dedupe: only the newest open request of a match stays open.
UPDATE "PostponementRequest" AS p
   SET "status" = 'WITHDRAWN', "decidedAt" = COALESCE(p."decidedAt", now()), "updatedAt" = now()
 WHERE p."status" IN ('REQUESTED', 'CONSENTED', 'DECLINED')
   AND EXISTS (
     SELECT 1 FROM "PostponementRequest" AS q
      WHERE q."teamPairingId" = p."teamPairingId"
        AND q."status" IN ('REQUESTED', 'CONSENTED', 'DECLINED')
        AND (q."createdAt" > p."createdAt" OR (q."createdAt" = p."createdAt" AND q."id" > p."id"))
   );

-- One open request per match.
CREATE UNIQUE INDEX IF NOT EXISTS "PostponementRequest_open_per_match_key"
  ON "PostponementRequest"("teamPairingId")
  WHERE "status" IN ('REQUESTED', 'CONSENTED', 'DECLINED');
