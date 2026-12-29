-- CreateTable
CREATE TABLE "OfflineActivity" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "code" TEXT,
    "source" TEXT NOT NULL,
    "installationId" TEXT,
    "appVersion" TEXT,
    "os" TEXT,
    "device" TEXT,
    "targetType" TEXT,
    "targetId" TEXT,
    "targetName" TEXT,

    CONSTRAINT "OfflineActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfflineUserStatDaily" (
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OfflineUserStatDaily_pkey" PRIMARY KEY ("userId","day","kind")
);

-- CreateIndex
CREATE INDEX "OfflineActivity_userId_at_idx" ON "OfflineActivity"("userId", "at");

-- CreateIndex
CREATE INDEX "OfflineActivity_at_idx" ON "OfflineActivity"("at");

-- CreateIndex
CREATE INDEX "OfflineUserStatDaily_day_idx" ON "OfflineUserStatDaily"("day");

-- AddForeignKey
ALTER TABLE "OfflineActivity" ADD CONSTRAINT "OfflineActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfflineUserStatDaily" ADD CONSTRAINT "OfflineUserStatDaily_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

