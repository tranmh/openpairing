-- Enable pg_trgm extension for trigram-based similarity search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN trigram index on RatingListEntry.name for fast ILIKE searches (~100x speedup with ~100K rows)
CREATE INDEX IF NOT EXISTS "RatingListEntry_name_trgm_idx"
  ON "RatingListEntry" USING gin (name gin_trgm_ops);
