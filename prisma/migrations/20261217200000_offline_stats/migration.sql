
-- CreateTable
CREATE TABLE "OfflineInstallation" (
    "id" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "lastHelloAt" TIMESTAMP(3),
    "appVersion" TEXT NOT NULL,
    "os" TEXT NOT NULL,
    "locale" TEXT,
    "helloCount" INTEGER NOT NULL DEFAULT 0,
    "syncCount" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncUserId" TEXT,

    CONSTRAINT "OfflineInstallation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflineStatDaily" (
    "day" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "appVersion" TEXT NOT NULL,
    "os" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OfflineStatDaily_pkey" PRIMARY KEY ("day","kind","appVersion","os")
);

-- CreateIndex
CREATE INDEX "OfflineInstallation_lastSeenAt_idx" ON "OfflineInstallation"("lastSeenAt");

-- CreateIndex
CREATE INDEX "OfflineInstallation_lastSyncUserId_idx" ON "OfflineInstallation"("lastSyncUserId");

-- AddForeignKey
ALTER TABLE "OfflineInstallation" ADD CONSTRAINT "OfflineInstallation_lastSyncUserId_fkey" FOREIGN KEY ("lastSyncUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

