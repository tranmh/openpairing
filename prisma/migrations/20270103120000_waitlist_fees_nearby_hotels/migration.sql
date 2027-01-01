-- Waiting list, entry fees with receipts, postal code and hotels
-- (docs/plans/waitlist-fees-nearby-hotels.md).
--
-- Impact: additive. Enum values, nullable columns, three new tables, one
-- trigger on a new table. No existing row is rewritten.
-- Locks: ACCESS EXCLUSIVE on Tournament, Player and Registration for the
-- catalogue change only (nullable columns without a default: no rewrite), and
-- for the unique index on the all-NULL Registration.promotionTokenHash.
-- Rollback: drop the new tables, the trigger function and the new columns. The
-- enum values stay (PostgreSQL cannot drop one); before that, move WAITLISTED
-- registrations to REJECTED and REFUNDED players to UNPAID.

-- CreateEnum
CREATE TYPE "FeeMethod" AS ENUM ('CASH', 'TRANSFER');

-- CreateEnum
CREATE TYPE "ReceiptKind" AS ENUM ('RECEIPT', 'CANCELLATION');

-- AlterEnum
ALTER TYPE "RegistrationStatus" ADD VALUE 'WAITLISTED';

-- AlterEnum
ALTER TYPE "FeeStatus" ADD VALUE 'REFUNDED';

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "accommodations" TEXT,
ADD COLUMN     "entryFeeTiers" TEXT,
ADD COLUMN     "organizerAddress" TEXT,
ADD COLUMN     "postalCode" TEXT;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "feeAmount" DECIMAL(10,2),
ADD COLUMN     "feeMethod" "FeeMethod",
ADD COLUMN     "feePaidAt" TIMESTAMP(3),
ADD COLUMN     "feeTier" JSONB;

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN     "feeAmount" DECIMAL(10,2),
ADD COLUMN     "feeTier" JSONB,
ADD COLUMN     "promotedAt" TIMESTAMP(3),
ADD COLUMN     "promotionMail" TEXT,
ADD COLUMN     "promotionTokenHash" TEXT,
ADD COLUMN     "waitlistPosition" INTEGER;

-- CreateTable
CREATE TABLE "WaitlistEvent" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "registrationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaitlistEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "issuerId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" "ReceiptKind" NOT NULL DEFAULT 'RECEIPT',
    "cancelsId" TEXT,
    "tournamentId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptCounter" (
    "issuerId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "ReceiptCounter_pkey" PRIMARY KEY ("issuerId","year")
);

-- CreateIndex
CREATE INDEX "WaitlistEvent_tournamentId_createdAt_idx" ON "WaitlistEvent"("tournamentId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_cancelsId_key" ON "Receipt"("cancelsId");

-- CreateIndex
CREATE INDEX "Receipt_tournamentId_idx" ON "Receipt"("tournamentId");

-- CreateIndex
CREATE INDEX "Receipt_playerId_idx" ON "Receipt"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_issuerId_year_number_key" ON "Receipt"("issuerId", "year", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Registration_promotionTokenHash_key" ON "Registration"("promotionTokenHash");

-- AddForeignKey
ALTER TABLE "WaitlistEvent" ADD CONSTRAINT "WaitlistEvent_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A receipt is a finished document: nothing on it is ever changed. A
-- correction is a cancellation and a new receipt.
CREATE FUNCTION receipt_is_final() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A receipt cannot be changed';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER receipt_no_update BEFORE UPDATE ON "Receipt"
FOR EACH ROW EXECUTE FUNCTION receipt_is_final();
