-- Restore expiresAt on MagicLinkToken (security: tokens previously had no
-- TTL, so a leaked link was valid until the tournament reached COMPLETED).
-- Existing rows get expiresAt = createdAt (i.e., already expired) so the
-- migration forces rotation rather than silently extending old tokens.

-- AlterTable
ALTER TABLE "MagicLinkToken" ADD COLUMN "expiresAt" TIMESTAMP(3);
UPDATE "MagicLinkToken" SET "expiresAt" = "createdAt" WHERE "expiresAt" IS NULL;
ALTER TABLE "MagicLinkToken" ALTER COLUMN "expiresAt" SET NOT NULL;

-- CreateIndex
CREATE INDEX "MagicLinkToken_expiresAt_idx" ON "MagicLinkToken"("expiresAt");
