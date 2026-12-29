/*
  Warnings:

  - You are about to drop the column `expiresAt` on the `MagicLinkToken` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "MagicLinkToken" DROP COLUMN "expiresAt";
