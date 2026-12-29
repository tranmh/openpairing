-- Defensive dedupe: drop any pre-existing duplicates before creating the
-- partial unique indexes, so prod databases that accumulated duplicates from
-- mid-import retries don't block the migration.
-- Keeps the lowest id within each conflict group.

DELETE FROM "RatingListEntry" a USING "RatingListEntry" b
 WHERE a.id > b.id
   AND a."ratingListId" = b."ratingListId"
   AND a."pkz" IS NOT NULL AND a."pkz" = b."pkz";

DELETE FROM "RatingListEntry" a USING "RatingListEntry" b
 WHERE a.id > b.id
   AND a."ratingListId" = b."ratingListId"
   AND a."fideId" IS NOT NULL AND a."fideId" = b."fideId";

DELETE FROM "RatingListEntry" a USING "RatingListEntry" b
 WHERE a.id > b.id
   AND a."ratingListId" = b."ratingListId"
   AND a."nationalId" IS NOT NULL AND a."nationalId" = b."nationalId"
   AND a."nationalId" NOT LIKE '%-0';

-- DWZ: pkz is the canonical lifetime DSB id, populated by the parser at
-- src/lib/rating-lists/dwz-parser.ts:153 from CSV column `ID`.
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_pkz_key"
  ON "RatingListEntry"("ratingListId", "pkz")
  WHERE "pkz" IS NOT NULL;

-- FIDE: fideId is the canonical key. DWZ rows may also have fideId populated
-- (when the player has both); the partial-unique constraint covers both.
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_fideId_key"
  ON "RatingListEntry"("ratingListId", "fideId")
  WHERE "fideId" IS NOT NULL;

-- nationalId: dedupe real DWZ rows but allow `-0` placeholder collisions.
-- DWZ encodes club-less / member-less entries as `<vkz>-0` (six rows on prod
-- shared `70001-0`, two rows shared `D3043-0`); these are real source-data
-- duplicates and must be allowed.
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_nationalId_key"
  ON "RatingListEntry"("ratingListId", "nationalId")
  WHERE "nationalId" IS NOT NULL AND "nationalId" NOT LIKE '%-0';
