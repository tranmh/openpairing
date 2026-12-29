-- Category prizes with a "no double prizes" rule (D6.3) and the rounding of
-- shared prizes (D6.2), docs/plans/arbiter-case-decisions.md.
-- Additive only: every existing row keeps today's behaviour (no category
-- prize, shares in cents; the double-prize rule has nothing to act on while a
-- tournament has no category prize).

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN "prizeDoublePrizes" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN "prizeRounding" TEXT NOT NULL DEFAULT 'CENT';

-- AlterTable
ALTER TABLE "CategoryConfig" ADD COLUMN "prizeAmounts" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[];
