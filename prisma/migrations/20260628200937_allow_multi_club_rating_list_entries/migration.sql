-- Allow DSB players to keep ALL their club memberships (Zweitmitgliedschaft):
-- one RatingListEntry row per (player, club) within a rating list.
--
-- Before this migration the (ratingListId, pkz) unique index collapsed a
-- multi-club player to a single row. Because the source CSV often lists the
-- PASSIVE membership before the ACTIVE one, the bulk insert's
-- `ON CONFLICT DO NOTHING` kept the passive row and silently dropped the
-- player's ACTIVE (authoritative playing) club — hiding them from that club's
-- directory roster. On the 2026-06-28 list this dropped ~3,656 membership rows
-- (3,424 players with >1 membership; 1,855 with their active club discarded).
--
-- The natural per-row key within a list is the (player, club) membership:
--   - DWZ rows: nationalId = "<vkz>-<mgl>" (already uniquely identifies it).
--   - FIDE rows: fideId (no club; the player appears once).
-- pkz is the lifetime PERSON id, not a per-row key, so its uniqueness is wrong.

-- 1. Drop pkz uniqueness. A person legitimately has several rows (one per club)
--    in one list; the plain @@index([pkz]) for lookups is kept (created by
--    Prisma from schema.prisma, not dropped here).
DROP INDEX IF EXISTS "RatingListEntry_ratingListId_pkz_key";

-- 2. Re-scope fideId uniqueness to PURE FIDE rows. DWZ rows also carry fideId
--    (~40% do), and a multi-club DWZ player shares ONE fideId across all their
--    membership rows — so the old (ratingListId, fideId) index would ALSO drop
--    the second membership. FIDE-list rows never have a nationalId; DWZ rows
--    always do — so `nationalId IS NULL` selects exactly the FIDE rows that need
--    fideId dedup, while DWZ rows fall through to the nationalId index below.
DROP INDEX IF EXISTS "RatingListEntry_ratingListId_fideId_key";
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_fideId_key"
  ON "RatingListEntry"("ratingListId", "fideId")
  WHERE "fideId" IS NOT NULL AND "nationalId" IS NULL;

-- 3. nationalId is now the sole DWZ membership dedup key (one row per
--    (player, club)), keeping the existing `-0` placeholder exception. The index
--    RatingListEntry_ratingListId_nationalId_key from migration 20260425151452
--    is unchanged and already enforces this — re-asserted here idempotently in
--    case an environment is missing it.
CREATE UNIQUE INDEX IF NOT EXISTS "RatingListEntry_ratingListId_nationalId_key"
  ON "RatingListEntry"("ratingListId", "nationalId")
  WHERE "nationalId" IS NOT NULL AND "nationalId" NOT LIKE '%-0';
