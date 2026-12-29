-- Arbiter flexibility, Phase 6 (docs/plans/arbiter-flexibility.md): test copies.
-- Impact: every row and column survives; "isTestCopy" is a constant-default
-- boolean (catalog-only on PostgreSQL 16, no rewrite, every existing
-- tournament reads false), "testCopyOfId" a nullable column without default
-- (metadata-only, NULL everywhere). No backfill.
-- Locks: ADD COLUMN takes a brief ACCESS EXCLUSIVE on "Tournament" (catalog
-- change only); CREATE INDEX takes SHARE (writes to "Tournament" wait while
-- the index over all-NULL values is built: milliseconds for thousands of
-- rows); the foreign key takes SHARE ROW EXCLUSIVE and validates NULLs only.
-- The index also keeps a tournament DELETE from scanning "Tournament" for
-- test copies that point at it (ON DELETE SET NULL).
-- Rollback: DROP INDEX "Tournament_testCopyOfId_idx";
--           ALTER TABLE "Tournament" DROP CONSTRAINT "Tournament_testCopyOfId_fkey";
--           ALTER TABLE "Tournament" DROP COLUMN "testCopyOfId", DROP COLUMN "isTestCopy";
-- (only after every test copy is deleted: otherwise they become real tournaments).

-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "isTestCopy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "testCopyOfId" TEXT;

-- CreateIndex
CREATE INDEX "Tournament_testCopyOfId_idx" ON "Tournament"("testCopyOfId");

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_testCopyOfId_fkey" FOREIGN KEY ("testCopyOfId") REFERENCES "Tournament"("id") ON DELETE SET NULL ON UPDATE CASCADE;
