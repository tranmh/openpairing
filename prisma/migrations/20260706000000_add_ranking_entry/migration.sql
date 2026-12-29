-- Materialized person-level ranking table. NEW empty table only — no existing
-- table, row, or column is touched. CREATE TABLE / CREATE INDEX take ACCESS
-- EXCLUSIVE only on the brand-new relation (sub-millisecond, no contention with
-- the live rating-list or tournament tables). Backfill happens via the
-- ranking-refresh job (src/lib/rankings/refresh-rankings.ts) after the next
-- rating-list import, NOT in this migration. Rollback = DROP TABLE.
--
-- One row per human: personKey = pkz (DSB) or 'fide:'||fideId (FIDE-only).
-- All ranking indexes live here so RatingListEntry (import hot path) gains none.
-- The composite (active, <rating> DESC) indexes serve the default active-only
-- top lists; DESC order matches the only sort the UI offers.
CREATE TABLE "RankingEntry" (
    "id"         TEXT NOT NULL,
    "personKey"  TEXT NOT NULL,
    "name"       TEXT NOT NULL,
    "title"      TEXT,
    "fideId"     TEXT,
    "pkz"        TEXT,
    "dwz"        INTEGER,
    "dwzIndex"   INTEGER,
    "fideStd"    INTEGER,
    "fideRapid"  INTEGER,
    "fideBlitz"  INTEGER,
    "birthYear"  INTEGER,
    "sex"        TEXT,
    "federation" TEXT,
    "club"       TEXT,
    "clubSlug"   TEXT,
    "city"       TEXT,
    "state"      TEXT,
    "active"     BOOLEAN NOT NULL DEFAULT true,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankingEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RankingEntry_personKey_key" ON "RankingEntry"("personKey");

CREATE INDEX "RankingEntry_active_dwz_idx" ON "RankingEntry"("active", "dwz" DESC);

CREATE INDEX "RankingEntry_active_fideStd_idx" ON "RankingEntry"("active", "fideStd" DESC);

CREATE INDEX "RankingEntry_active_fideRapid_idx" ON "RankingEntry"("active", "fideRapid" DESC);

CREATE INDEX "RankingEntry_active_fideBlitz_idx" ON "RankingEntry"("active", "fideBlitz" DESC);

CREATE INDEX "RankingEntry_clubSlug_idx" ON "RankingEntry"("clubSlug");

CREATE INDEX "RankingEntry_federation_idx" ON "RankingEntry"("federation");

CREATE INDEX "RankingEntry_state_idx" ON "RankingEntry"("state");
