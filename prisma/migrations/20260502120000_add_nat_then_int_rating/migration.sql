-- AlterEnum
ALTER TYPE "SortingDisplay" ADD VALUE 'NAT_THEN_INT_RATING';

-- AlterTable: change column default for new tournaments only.
-- Existing rows keep their stored value (NATIONAL_RATING for legacy data,
-- or whatever was explicitly set). No data rewrite, no lock concerns.
ALTER TABLE "Tournament" ALTER COLUMN "sortingDisplay" SET DEFAULT 'NAT_THEN_INT_RATING';
