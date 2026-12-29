-- CreateEnum
CREATE TYPE "ProfileConsent" AS ENUM ('NONE', 'OPT_IN', 'OPT_OUT');

-- CreateEnum
CREATE TYPE "FeeStatus" AS ENUM ('WAIVED', 'PAID', 'UNPAID');

-- CreateEnum
CREATE TYPE "MagicLinkScope" AS ENUM ('TOURNAMENT_PORTAL', 'PROFILE_CLAIM', 'WALK_IN_PORTAL');

-- CreateEnum
CREATE TYPE "ExcludedRoundStatus" AS ENUM ('AUTO', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ExcludedRoundRequestor" AS ENUM ('PLAYER', 'ARBITER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "RegistrantRelationship" AS ENUM ('SELF', 'PARENT', 'COACH', 'OTHER');

-- CreateEnum
CREATE TYPE "EmailPreferenceKind" AS ENUM ('REMINDER', 'PAIRING_PUBLISHED', 'TOURNAMENT_COMPLETED', 'PROFILE_CLAIM', 'ALL');

-- CreateEnum
CREATE TYPE "ReminderKind" AS ENUM ('SEVEN_DAYS', 'ONE_DAY');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('PENDING', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ProfileClaimMethod" AS ENUM ('EMAIL', 'ARBITER_CODE');

-- CreateEnum
CREATE TYPE "HighlightType" AS ENUM ('GIANT_SLAYER', 'UPSET_GIANT_SLAYER', 'STREAK_3', 'STREAK_5', 'COMEBACK', 'CLUB_DERBY', 'PERFECT_HALF', 'BOARD_HERO');

-- CreateEnum
CREATE TYPE "BadgeType" AS ENUM ('PERFECT_SCORE', 'COMEBACK_KID', 'GIANT_SLAYER', 'MARATHON_GAME', 'CLUB_CHAMPION', 'DWZ_NORM', 'NO_FORFEITS', 'COLOR_BALANCED', 'IRON_PLAYER_10', 'IRON_PLAYER_25', 'IRON_PLAYER_50', 'CENTURION', 'RIVALRY_WON', 'STREAK', 'TEAM_CARRIER');

-- AlterTable
ALTER TABLE "ExcludedRound" ADD COLUMN     "note" TEXT,
ADD COLUMN     "requestedAt" TIMESTAMP(3),
ADD COLUMN     "requestedBy" "ExcludedRoundRequestor" NOT NULL DEFAULT 'ARBITER',
ADD COLUMN     "status" "ExcludedRoundStatus" NOT NULL DEFAULT 'APPROVED';

-- AlterTable
ALTER TABLE "MagicLinkToken" ADD COLUMN     "playerId" TEXT,
ADD COLUMN     "profileKey" TEXT,
ADD COLUMN     "scope" "MagicLinkScope" NOT NULL DEFAULT 'TOURNAMENT_PORTAL',
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "tournamentId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "acceptedPrivacyVersion" TEXT,
ADD COLUMN     "acceptedRulesVersion" TEXT,
ADD COLUMN     "claimCode" TEXT,
ADD COLUMN     "entryFeeStatus" "FeeStatus" NOT NULL DEFAULT 'UNPAID',
ADD COLUMN     "firstPortalVisitAt" TIMESTAMP(3),
ADD COLUMN     "photoConsent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "preferredLocale" TEXT NOT NULL DEFAULT 'de',
ADD COLUMN     "profileConsent" "ProfileConsent" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "registeredBy" JSONB,
ADD COLUMN     "withdrawnAt" TIMESTAMP(3),
ADD COLUMN     "withdrawnReason" TEXT;

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "byeRequestCutoffHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "defaultFeeStatus" "FeeStatus" NOT NULL DEFAULT 'UNPAID',
ADD COLUMN     "disputeWindowMinutes" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "entryFeeAmount" DECIMAL(10,2),
ADD COLUMN     "privacyVersion" TEXT NOT NULL DEFAULT '1.0',
ADD COLUMN     "profileVisibilityDefault" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "rulesText" TEXT,
ADD COLUMN     "rulesUrl" TEXT,
ADD COLUMN     "rulesVersion" TEXT;

-- CreateTable
CREATE TABLE "PlayerProfile" (
    "id" TEXT NOT NULL,
    "profileKey" TEXT NOT NULL,
    "publicSlug" TEXT,
    "displayName" TEXT,
    "bio" TEXT,
    "consent" "ProfileConsent" NOT NULL DEFAULT 'NONE',
    "claimedByUserId" TEXT,
    "claimedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderSent" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "kind" "ReminderKind" NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "ReminderSent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Highlight" (
    "id" TEXT NOT NULL,
    "type" "HighlightType" NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "playerId" TEXT NOT NULL,

    CONSTRAINT "Highlight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AchievementBadge" (
    "id" TEXT NOT NULL,
    "type" "BadgeType" NOT NULL,
    "payload" JSONB NOT NULL,
    "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "profileId" TEXT NOT NULL,

    CONSTRAINT "AchievementBadge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailPreference" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "kind" "EmailPreferenceKind" NOT NULL,
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResultDispute" (
    "id" TEXT NOT NULL,
    "claimedResult" "GameResult" NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'PENDING',
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "pairingId" TEXT,
    "boardPairingId" TEXT,
    "raisedByPlayerId" TEXT NOT NULL,
    "resolvedByUserId" TEXT,

    CONSTRAINT "ResultDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProfileErasureRequest" (
    "id" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "executeAt" TIMESTAMP(3) NOT NULL,
    "executedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "profileId" TEXT NOT NULL,

    CONSTRAINT "ProfileErasureRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlayerProfile_profileKey_key" ON "PlayerProfile"("profileKey");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerProfile_publicSlug_key" ON "PlayerProfile"("publicSlug");

-- CreateIndex
CREATE INDEX "PlayerProfile_claimedByUserId_idx" ON "PlayerProfile"("claimedByUserId");

-- CreateIndex
CREATE INDEX "PlayerProfile_consent_idx" ON "PlayerProfile"("consent");

-- CreateIndex
CREATE INDEX "ReminderSent_sentAt_idx" ON "ReminderSent"("sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderSent_tournamentId_email_kind_key" ON "ReminderSent"("tournamentId", "email", "kind");

-- CreateIndex
CREATE INDEX "Highlight_playerId_dismissedAt_idx" ON "Highlight"("playerId", "dismissedAt");

-- CreateIndex
CREATE INDEX "Highlight_playerId_createdAt_idx" ON "Highlight"("playerId", "createdAt");

-- CreateIndex
CREATE INDEX "Highlight_type_idx" ON "Highlight"("type");

-- CreateIndex
CREATE INDEX "AchievementBadge_profileId_idx" ON "AchievementBadge"("profileId");

-- CreateIndex
CREATE INDEX "AchievementBadge_type_idx" ON "AchievementBadge"("type");

-- CreateIndex
CREATE UNIQUE INDEX "AchievementBadge_profileId_type_payload_key" ON "AchievementBadge"("profileId", "type", "payload");

-- CreateIndex
CREATE INDEX "EmailPreference_email_idx" ON "EmailPreference"("email");

-- CreateIndex
CREATE UNIQUE INDEX "EmailPreference_email_kind_key" ON "EmailPreference"("email", "kind");

-- CreateIndex
CREATE INDEX "ResultDispute_status_idx" ON "ResultDispute"("status");

-- CreateIndex
CREATE INDEX "ResultDispute_pairingId_idx" ON "ResultDispute"("pairingId");

-- CreateIndex
CREATE INDEX "ResultDispute_boardPairingId_idx" ON "ResultDispute"("boardPairingId");

-- CreateIndex
CREATE UNIQUE INDEX "ProfileErasureRequest_signature_key" ON "ProfileErasureRequest"("signature");

-- CreateIndex
CREATE INDEX "ProfileErasureRequest_profileId_idx" ON "ProfileErasureRequest"("profileId");

-- CreateIndex
CREATE INDEX "ProfileErasureRequest_executeAt_idx" ON "ProfileErasureRequest"("executeAt");

-- CreateIndex
CREATE INDEX "ExcludedRound_status_idx" ON "ExcludedRound"("status");

-- CreateIndex
CREATE INDEX "MagicLinkToken_playerId_idx" ON "MagicLinkToken"("playerId");

-- CreateIndex
CREATE INDEX "MagicLinkToken_profileKey_idx" ON "MagicLinkToken"("profileKey");

-- CreateIndex
CREATE UNIQUE INDEX "Player_claimCode_key" ON "Player"("claimCode");

-- CreateIndex
CREATE INDEX "Player_withdrawnAt_idx" ON "Player"("withdrawnAt");

-- AddForeignKey
ALTER TABLE "MagicLinkToken" ADD CONSTRAINT "MagicLinkToken_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerProfile" ADD CONSTRAINT "PlayerProfile_claimedByUserId_fkey" FOREIGN KEY ("claimedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderSent" ADD CONSTRAINT "ReminderSent_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Highlight" ADD CONSTRAINT "Highlight_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AchievementBadge" ADD CONSTRAINT "AchievementBadge_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResultDispute" ADD CONSTRAINT "ResultDispute_pairingId_fkey" FOREIGN KEY ("pairingId") REFERENCES "Pairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResultDispute" ADD CONSTRAINT "ResultDispute_boardPairingId_fkey" FOREIGN KEY ("boardPairingId") REFERENCES "BoardPairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResultDispute" ADD CONSTRAINT "ResultDispute_raisedByPlayerId_fkey" FOREIGN KEY ("raisedByPlayerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResultDispute" ADD CONSTRAINT "ResultDispute_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileErasureRequest" ADD CONSTRAINT "ProfileErasureRequest_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "PlayerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

