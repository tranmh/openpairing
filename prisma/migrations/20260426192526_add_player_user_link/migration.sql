-- Phase B of returning-player-to-player-account plan: link Player to User
-- (the email holder / registrant). Nullable so walk-in players (no email)
-- stay unlinked until claim, and so backfill can run incrementally.

-- AlterTable
ALTER TABLE "Player" ADD COLUMN "userId" TEXT;

-- CreateIndex
CREATE INDEX "Player_userId_idx" ON "Player"("userId");

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
