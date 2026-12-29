-- AlterEnum
ALTER TYPE "RatingListType" ADD VALUE 'DWZ';

-- AlterTable
ALTER TABLE "RatingListEntry" ADD COLUMN     "dwzIndex" INTEGER,
ADD COLUMN     "pkz" TEXT;

-- CreateIndex
CREATE INDEX "RatingListEntry_pkz_idx" ON "RatingListEntry"("pkz");
