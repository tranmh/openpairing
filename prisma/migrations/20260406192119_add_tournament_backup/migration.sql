-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "autoBackup" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "TournamentBackup" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "roundNumber" INTEGER,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "TournamentBackup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TournamentBackup_tournamentId_idx" ON "TournamentBackup"("tournamentId");

-- CreateIndex
CREATE INDEX "TournamentBackup_createdAt_idx" ON "TournamentBackup"("createdAt");

-- AddForeignKey
ALTER TABLE "TournamentBackup" ADD CONSTRAINT "TournamentBackup_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
