-- DropForeignKey
ALTER TABLE "BoardPairing" DROP CONSTRAINT "BoardPairing_whitePlayerId_fkey";

-- DropForeignKey
ALTER TABLE "Pairing" DROP CONSTRAINT "Pairing_whitePlayerId_fkey";

-- AddForeignKey
ALTER TABLE "Pairing" ADD CONSTRAINT "Pairing_whitePlayerId_fkey" FOREIGN KEY ("whitePlayerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardPairing" ADD CONSTRAINT "BoardPairing_whitePlayerId_fkey" FOREIGN KEY ("whitePlayerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;
