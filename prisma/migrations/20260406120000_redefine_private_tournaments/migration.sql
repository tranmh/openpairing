-- Backfill publicSlug for tournaments that don't have one
UPDATE "Tournament" SET "publicSlug" = "id" WHERE "publicSlug" IS NULL;

-- Make publicSlug non-nullable
ALTER TABLE "Tournament" ALTER COLUMN "publicSlug" SET NOT NULL;

-- Add invite-only registration fields
ALTER TABLE "Tournament" ADD COLUMN "isInviteOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tournament" ADD COLUMN "registrationToken" TEXT;
CREATE UNIQUE INDEX "Tournament_registrationToken_key" ON "Tournament"("registrationToken");

-- Remove isPublished (no longer needed — all tournaments are public)
ALTER TABLE "Tournament" DROP COLUMN "isPublished";
