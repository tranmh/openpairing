-- AlterTable
-- Additive, nullable column. PostgreSQL adds a nullable column without a
-- default as a metadata-only change (no table rewrite, no lock beyond a brief
-- ACCESS EXCLUSIVE for the catalog update), so this is safe on the large
-- RatingListEntry table. Existing rows keep NULL until the next DWZ import
-- repopulates them; NULL means "active/passive unknown" and the search merge
-- falls back to list-type priority for those rows.
ALTER TABLE "RatingListEntry" ADD COLUMN "membershipActive" BOOLEAN;
