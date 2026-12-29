-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "heroImageUrl" TEXT,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;

-- CreateIndex
CREATE INDEX "Tournament_dateFrom_idx" ON "Tournament"("dateFrom");

-- CreateIndex
CREATE INDEX "Tournament_type_idx" ON "Tournament"("type");
