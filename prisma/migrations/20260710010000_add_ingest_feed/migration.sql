-- Publishing hub — Phase 3. Fully ADDITIVE: one new enum + one new table.
--
-- Migration impact:
--   Survives: no existing table, row, or column is touched.
--   Changes:  new IngestFeedStatus enum; new empty IngestFeed table + one index.
--   Lock:     CREATE TYPE / CREATE TABLE / CREATE INDEX take ACCESS EXCLUSIVE
--             only on the brand-new relations (sub-millisecond, no contention).
--   Rollback: DROP TABLE "IngestFeed"; DROP TYPE "IngestFeedStatus". No data loss.

-- CreateEnum
CREATE TYPE "IngestFeedStatus" AS ENUM ('ACTIVE', 'PAUSED', 'ERROR');

-- CreateTable
CREATE TABLE "IngestFeed" (
    "id"              TEXT NOT NULL,
    "source"          "IngestSource" NOT NULL,
    "ref"             TEXT NOT NULL,
    "mode"            TEXT NOT NULL DEFAULT 'SINGLE',
    "label"           TEXT,
    "status"          "IngestFeedStatus" NOT NULL DEFAULT 'PAUSED',
    "intervalMinutes" INTEGER NOT NULL DEFAULT 60,
    "publishOnIngest" BOOLEAN NOT NULL DEFAULT false,
    "ownerUserId"     TEXT,
    "ratedFide"       BOOLEAN NOT NULL DEFAULT false,
    "ratedNational"   BOOLEAN NOT NULL DEFAULT false,
    "lastPolledAt"    TIMESTAMP(3),
    "lastSyncCursor"  TEXT,
    "backfillCursor"  TEXT,
    "backfillUntil"   TIMESTAMP(3),
    "backfillDone"    BOOLEAN NOT NULL DEFAULT false,
    "lastError"       TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IngestFeed_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IngestFeed_status_source_idx" ON "IngestFeed"("status", "source");
