-- CreateEnum
CREATE TYPE "KoGrandFinalMode" AS ENUM ('SINGLE_FINAL', 'BRACKET_RESET');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "koGrandFinalMode" "KoGrandFinalMode";
