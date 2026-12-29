-- Restore the GIN trigram indexes that prisma migrate dev tried to drop in
-- 20260425164316. Prisma's diff doesn't see raw-SQL indexes from earlier
-- migrations and treats them as drift. The previous migration's DROP line
-- was removed before deployment, so prod still has these — IF NOT EXISTS
-- makes this a no-op there. Local development DBs that already ran the
-- unedited migration get the indexes back.

-- pg_trgm should already be enabled (from 20260406075609); IF NOT EXISTS guards
-- against the edge case where it isn't.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "RatingListEntry_name_trgm_idx"
  ON "RatingListEntry" USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "RatingListEntry_club_trgm_idx"
  ON "RatingListEntry" USING gin (club gin_trgm_ops);
