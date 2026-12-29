-- Re-create the trigram index on RatingListEntry.club if missing.
-- Idempotent. The previous admin_notifications migration (an earlier draft of it)
-- spuriously dropped this index because it isn't expressed in schema.prisma;
-- this restores it on any DB that ran that draft. No-op on DBs where the index already exists.
CREATE INDEX IF NOT EXISTS "RatingListEntry_club_trgm_idx"
  ON "RatingListEntry" USING gin (club gin_trgm_ops);
