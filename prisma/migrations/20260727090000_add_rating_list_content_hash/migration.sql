-- Additive, metadata-only: nullable column, no default, no rewrite.
-- Existing rows keep NULL, so the first sync after deploy re-imports once and
-- stamps the hash. See docs/plans/daily-dwz-sync.md for the impact statement.
ALTER TABLE "RatingList" ADD COLUMN "contentHash" TEXT;
