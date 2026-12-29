-- CreateEnum
CREATE TYPE "UnratedHandling" AS ENUM ('ESTIMATE_REQUIRED', 'SORT_TO_END', 'BLANKET_DEFAULT');

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "unratedDefaultRating" INTEGER,
ADD COLUMN     "unratedHandling" "UnratedHandling" NOT NULL DEFAULT 'ESTIMATE_REQUIRED';
