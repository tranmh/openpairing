-- CreateEnum
CREATE TYPE "TournamentImageKind" AS ENUM ('BANNER', 'GALLERY');

-- CreateEnum
CREATE TYPE "TournamentImageStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditEventType" ADD VALUE 'IMAGE_UPLOADED';
ALTER TYPE "AuditEventType" ADD VALUE 'IMAGE_UPDATED';
ALTER TYPE "AuditEventType" ADD VALUE 'IMAGE_MODERATED';
ALTER TYPE "AuditEventType" ADD VALUE 'IMAGE_DELETED';

-- CreateTable
CREATE TABLE "TournamentImage" (
    "id" TEXT NOT NULL,
    "kind" "TournamentImageKind" NOT NULL DEFAULT 'GALLERY',
    "status" "TournamentImageStatus" NOT NULL DEFAULT 'APPROVED',
    "storageKey" TEXT NOT NULL,
    "thumbKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL DEFAULT 'image/webp',
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "uploadedByUserId" TEXT,
    "uploadedByPlayerId" TEXT,
    "uploadedByEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "TournamentImage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TournamentImage_tournamentId_kind_status_idx" ON "TournamentImage"("tournamentId", "kind", "status");

-- CreateIndex
CREATE INDEX "TournamentImage_uploadedByPlayerId_idx" ON "TournamentImage"("uploadedByPlayerId");

-- CreateIndex
CREATE INDEX "TournamentImage_uploadedByUserId_idx" ON "TournamentImage"("uploadedByUserId");

-- AddForeignKey
ALTER TABLE "TournamentImage" ADD CONSTRAINT "TournamentImage_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentImage" ADD CONSTRAINT "TournamentImage_uploadedByPlayerId_fkey" FOREIGN KEY ("uploadedByPlayerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentImage" ADD CONSTRAINT "TournamentImage_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
