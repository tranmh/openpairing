-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "subgroupId" TEXT;

-- CreateTable
CREATE TABLE "Subgroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "Subgroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Subgroup_tournamentId_idx" ON "Subgroup"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "Subgroup_tournamentId_name_key" ON "Subgroup"("tournamentId", "name");

-- CreateIndex
CREATE INDEX "Player_subgroupId_idx" ON "Player"("subgroupId");

-- AddForeignKey
ALTER TABLE "Subgroup" ADD CONSTRAINT "Subgroup_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_subgroupId_fkey" FOREIGN KEY ("subgroupId") REFERENCES "Subgroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
