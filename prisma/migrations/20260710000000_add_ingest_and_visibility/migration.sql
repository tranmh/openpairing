-- Publishing hub — Phase 2. Fully ADDITIVE: no existing row, column, or table
-- is altered destructively.
--
-- Migration impact:
--   Survives: every existing Tournament row and all columns/children, unchanged.
--   Changes:  two new enum types; five new columns on Tournament (four nullable,
--             one NOT NULL DEFAULT 'PUBLISHED'); one partial-ish unique index and
--             one btree index.
--   Lock:     each ADD COLUMN uses a constant default → metadata-only on PG11+
--             (no table rewrite), sub-second even at production scale. The unique
--             index builds over all-NULL (externalSource, externalRef) pairs, so
--             it is effectively empty at apply time. Existing rows backfill to
--             visibility='PUBLISHED', preserving "public the moment it is created".
--   Rollback: DROP the two indexes, the five columns, then the two enum types.
--             No data loss (all additive).

-- CreateEnum
CREATE TYPE "TournamentVisibility" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "IngestSource" AS ENUM ('TRF_URL', 'LICHESS', 'CHESS_RESULTS', 'OPENPAIRING_JSON', 'MANUAL_UPLOAD');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "visibility" "TournamentVisibility" NOT NULL DEFAULT 'PUBLISHED';
ALTER TABLE "Tournament" ADD COLUMN "externalSource" "IngestSource";
ALTER TABLE "Tournament" ADD COLUMN "externalRef" TEXT;
ALTER TABLE "Tournament" ADD COLUMN "sourceContentHash" TEXT;
ALTER TABLE "Tournament" ADD COLUMN "lastSyncedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Tournament_externalSource_externalRef_key" ON "Tournament"("externalSource", "externalRef");

-- CreateIndex
CREATE INDEX "Tournament_visibility_dateFrom_idx" ON "Tournament"("visibility", "dateFrom");
