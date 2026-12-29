-- GIN trigram index on RatingListEntry.club for fast case-insensitive ILIKE searches
CREATE INDEX IF NOT EXISTS "RatingListEntry_club_trgm_idx"
  ON "RatingListEntry" USING gin (club gin_trgm_ops);
