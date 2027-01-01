-- Knockout in WAM groups, losers of one upper round enter together,
-- self-registration requirements
-- (docs/plans/live-preview-group-knockout-slips-stats.md,
--  docs/plans/self-registration-v2.md).
--
-- Impact: columns with constant defaults or NULL on "Tournament" and
--   "Registration" (catalog change only, no row rewritten). One UPDATE sets
--   "koDropTogether" to false for every tournament that has bracket rounds
--   already, so a running double elimination keeps the pairing it began with.
--   No other data changes; existing tournaments keep "registrationOpen".
-- Locks: ACCESS EXCLUSIVE on "Tournament" and "Registration" for
--   milliseconds. ALTER TYPE ... ADD VALUE locks no table.
-- Rollback: drop the columns and the type "WamGameForm". The value WITHDRAWN
--   stays in "RegistrationStatus"; set such rows to REJECTED first.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- CreateEnum
CREATE TYPE "WamGameForm" AS ENUM ('ROUND_ROBIN', 'KNOCKOUT');

-- AlterEnum
ALTER TYPE "RegistrationStatus" ADD VALUE 'WITHDRAWN';

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "koDropTogether" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "registrationMaxPlayers" INTEGER,
ADD COLUMN     "registrationRequiredFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "wamGameForm" "WamGameForm" NOT NULL DEFAULT 'ROUND_ROBIN';

UPDATE "Tournament" SET "koDropTogether" = false
WHERE "id" IN (SELECT "tournamentId" FROM "Round" WHERE "koBracketType" IS NOT NULL);

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN     "fideCheck" TEXT,
ADD COLUMN     "manageTokenHash" TEXT,
ADD COLUMN     "registeredByUserId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Registration_manageTokenHash_key" ON "Registration"("manageTokenHash");

-- CreateIndex
CREATE INDEX "Registration_registeredByUserId_idx" ON "Registration"("registeredByUserId");

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_registeredByUserId_fkey" FOREIGN KEY ("registeredByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
