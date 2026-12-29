-- CreateIndex
CREATE INDEX "Pairing_roundId_boardNumber_idx" ON "Pairing"("roundId", "boardNumber");

-- CreateIndex
CREATE INDEX "Player_tournamentId_active_idx" ON "Player"("tournamentId", "active");
