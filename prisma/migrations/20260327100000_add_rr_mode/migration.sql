-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "rrMode" TEXT NOT NULL DEFAULT 'standard',
ADD COLUMN "rrHostPlayerId" TEXT;
