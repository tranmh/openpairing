-- Knockout: games per round, playing out decided matches, bidding for Black in
-- the Armageddon (docs/plans/knockout-live-tree.md).
--
-- What survives: every row of every table, every value. Nothing is updated.
-- What changes:
--   1. "Tournament" gets four columns, nullable or with a constant default:
--      "koRoundGames" (NULL: every round as "koGamesPerMatch" says),
--      "koPlayAllGames" (false: a match ends when it is decided, as before),
--      "koArmageddonBidding" (false: the arbiter names White, as before),
--      "koArmageddonMaxSeconds" (300, read only while bidding is on).
--   2. A new, empty table "ArmageddonBid".
-- Locks: ADD COLUMN with a constant default, or nullable, is catalog-only on
--   PostgreSQL >= 11 (no table rewrite): ACCESS EXCLUSIVE on "Tournament" for
--   milliseconds. The two foreign keys take SHARE ROW EXCLUSIVE on "Pairing"
--   and "Player" for milliseconds (the new table is empty).
-- Rollback (forward-fix preferred): drop the table and the four columns, then
--   `prisma migrate resolve --rolled-back 20261231100000_knockout_match_rules`.
--   Only bids and these settings are lost then; games and results stay.
-- Offline binary: the migration head moves; an older binary updates before it
--   syncs (as with every migration).

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "koArmageddonBidding" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "koArmageddonMaxSeconds" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN     "koPlayAllGames" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "koRoundGames" JSONB;

-- CreateTable
CREATE TABLE "ArmageddonBid" (
    "id" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "pairingId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,

    CONSTRAINT "ArmageddonBid_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ArmageddonBid_playerId_idx" ON "ArmageddonBid"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "ArmageddonBid_pairingId_playerId_key" ON "ArmageddonBid"("pairingId", "playerId");

-- AddForeignKey
ALTER TABLE "ArmageddonBid" ADD CONSTRAINT "ArmageddonBid_pairingId_fkey" FOREIGN KEY ("pairingId") REFERENCES "Pairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArmageddonBid" ADD CONSTRAINT "ArmageddonBid_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;
