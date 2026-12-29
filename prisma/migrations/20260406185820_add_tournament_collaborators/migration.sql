-- CreateEnum
CREATE TYPE "CollaboratorPermission" AS ENUM ('FULL', 'OPERATIONS');

-- CreateTable
CREATE TABLE "TournamentCollaborator" (
    "id" TEXT NOT NULL,
    "permission" "CollaboratorPermission" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tournamentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "TournamentCollaborator_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TournamentCollaborator_userId_idx" ON "TournamentCollaborator"("userId");

-- CreateIndex
CREATE INDEX "TournamentCollaborator_tournamentId_idx" ON "TournamentCollaborator"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "TournamentCollaborator_tournamentId_userId_key" ON "TournamentCollaborator"("tournamentId", "userId");

-- AddForeignKey
ALTER TABLE "TournamentCollaborator" ADD CONSTRAINT "TournamentCollaborator_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TournamentCollaborator" ADD CONSTRAINT "TournamentCollaborator_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
