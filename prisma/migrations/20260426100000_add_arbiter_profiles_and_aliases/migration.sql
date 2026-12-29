-- AlterTable
ALTER TABLE "User"
  ADD COLUMN "publicSlug"        TEXT,
  ADD COLUMN "profileEnabled"    BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "arbiterTitle"      TEXT,
  ADD COLUMN "arbiterFederation" TEXT,
  ADD COLUMN "bio"               TEXT,
  ADD COLUMN "avatarUrl"         TEXT,
  ADD COLUMN "bannerUrl"         TEXT,
  ADD COLUMN "accentColor"       TEXT,
  ADD COLUMN "socialLinks"       JSONB;

-- CreateIndex
CREATE UNIQUE INDEX "User_publicSlug_key" ON "User"("publicSlug");

-- CreateTable
CREATE TABLE "ArbiterAlias" (
  "id"             TEXT        NOT NULL,
  "normalizedName" TEXT        NOT NULL,
  "rawNames"       TEXT[],
  "userId"         TEXT,
  "claimedAt"      TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ArbiterAlias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArbiterAlias_normalizedName_key" ON "ArbiterAlias"("normalizedName");

-- CreateIndex
CREATE INDEX "ArbiterAlias_userId_idx" ON "ArbiterAlias"("userId");

-- AddForeignKey
ALTER TABLE "ArbiterAlias"
  ADD CONSTRAINT "ArbiterAlias_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
