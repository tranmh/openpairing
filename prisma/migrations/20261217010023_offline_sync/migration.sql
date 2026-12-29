-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "checkedOutAt" TIMESTAMP(3),
ADD COLUMN     "checkedOutById" TEXT,
ADD COLUMN     "checkedOutDevice" TEXT,
ADD COLUMN     "lastPushAt" TIMESTAMP(3),
ADD COLUMN     "remoteBaseUrl" TEXT,
ADD COLUMN     "remoteId" TEXT,
ADD COLUMN     "remoteRevision" INTEGER,
ADD COLUMN     "syncRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "syncState" TEXT;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "checkedOutAt" TIMESTAMP(3),
ADD COLUMN     "checkedOutById" TEXT,
ADD COLUMN     "checkedOutDevice" TEXT,
ADD COLUMN     "lastPushAt" TIMESTAMP(3),
ADD COLUMN     "remoteBaseUrl" TEXT,
ADD COLUMN     "remoteId" TEXT,
ADD COLUMN     "remoteRevision" INTEGER,
ADD COLUMN     "syncRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "syncState" TEXT;
