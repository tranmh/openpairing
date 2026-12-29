-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "prizeCurrency" TEXT NOT NULL DEFAULT 'EUR',
ADD COLUMN     "prizeSplitMethod" TEXT NOT NULL DEFAULT 'HORT';

-- CreateTable
CREATE TABLE "PrizeConfig" (
    "id" TEXT NOT NULL,
    "place" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "PrizeConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrizeConfig_tournamentId_idx" ON "PrizeConfig"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "PrizeConfig_tournamentId_place_key" ON "PrizeConfig"("tournamentId", "place");

-- AddForeignKey
ALTER TABLE "PrizeConfig" ADD CONSTRAINT "PrizeConfig_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
