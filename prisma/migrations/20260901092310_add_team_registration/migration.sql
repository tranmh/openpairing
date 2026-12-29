-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "allowTeamRegistration" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "TeamRegistration" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'PENDING',
    "teamData" JSONB NOT NULL,
    "rejectionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "teamId" TEXT,

    CONSTRAINT "TeamRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TeamRegistration_teamId_key" ON "TeamRegistration"("teamId");

-- CreateIndex
CREATE INDEX "TeamRegistration_tournamentId_status_idx" ON "TeamRegistration"("tournamentId", "status");

-- CreateIndex
CREATE INDEX "TeamRegistration_email_tournamentId_idx" ON "TeamRegistration"("email", "tournamentId");

-- AddForeignKey
ALTER TABLE "TeamRegistration" ADD CONSTRAINT "TeamRegistration_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamRegistration" ADD CONSTRAINT "TeamRegistration_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
