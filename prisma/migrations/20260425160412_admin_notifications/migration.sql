-- DropIndex
DROP INDEX "RatingListEntry_club_trgm_idx";

-- CreateTable
CREATE TABLE "ErrorNotification" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "lastError" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastNotifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "count" INTEGER NOT NULL DEFAULT 1,
    "pendingCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ErrorNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackupHeartbeat" (
    "id" TEXT NOT NULL,
    "lastSuccessAt" TIMESTAMP(3) NOT NULL,
    "lastFilename" TEXT,
    "lastSizeBytes" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BackupHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ErrorNotification_fingerprint_key" ON "ErrorNotification"("fingerprint");

-- CreateIndex
CREATE INDEX "ErrorNotification_category_lastSeenAt_idx" ON "ErrorNotification"("category", "lastSeenAt");
