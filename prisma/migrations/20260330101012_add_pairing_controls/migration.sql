-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "accelerationType" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "clubProtection" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "initialColor" TEXT NOT NULL DEFAULT 'AUTO';

-- CreateTable
CREATE TABLE "ForbiddenPair" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "player1Id" TEXT NOT NULL,
    "player2Id" TEXT NOT NULL,

    CONSTRAINT "ForbiddenPair_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ForbiddenPair_tournamentId_idx" ON "ForbiddenPair"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "ForbiddenPair_tournamentId_player1Id_player2Id_key" ON "ForbiddenPair"("tournamentId", "player1Id", "player2Id");

-- AddForeignKey
ALTER TABLE "ForbiddenPair" ADD CONSTRAINT "ForbiddenPair_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForbiddenPair" ADD CONSTRAINT "ForbiddenPair_player1Id_fkey" FOREIGN KEY ("player1Id") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForbiddenPair" ADD CONSTRAINT "ForbiddenPair_player2Id_fkey" FOREIGN KEY ("player2Id") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;
