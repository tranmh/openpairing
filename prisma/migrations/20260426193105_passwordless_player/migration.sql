-- Phase C of returning-player-to-player-account plan: passwordless PLAYER auth.
-- 1. Make User.passwordHash nullable so PLAYER Users never carry a credential.
-- 2. Add MagicLinkScope.USER_AUTH for cross-tournament email-link login.

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;

-- AlterEnum
ALTER TYPE "MagicLinkScope" ADD VALUE 'USER_AUTH';
