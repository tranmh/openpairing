-- Arbiter flexibility, final review fix 4 (docs/plans/arbiter-flexibility.md):
-- TeamPairing.matchNumber — the order a round's team matches are listed in.
--
-- Impact: every row and column survives. Every existing match gets a number
-- 1..n within its round: the bracket slot and game first (the order the
-- dashboard showed a knockout round in), then creation order (createdAt, id —
-- rows of one generation share createdAt, cuids grow in creation order).
-- Locks: the ADD COLUMN (nullable, no default) is catalog-only, a brief
-- ACCESS EXCLUSIVE; the UPDATE takes ROW EXCLUSIVE and writes a new version
-- of every TeamPairing row (one pass, a few seconds for 10^5 rows — team
-- matches are tens per tournament); SET NOT NULL takes ACCESS EXCLUSIVE for
-- one scan of the table to validate (no rewrite). Writers of TeamPairing wait
-- for the duration; readers wait only during the two ACCESS EXCLUSIVE steps.
-- Rollback: ALTER TABLE "TeamPairing" DROP COLUMN "matchNumber";
--           (and DELETE FROM "_prisma_migrations" WHERE migration_name =
--           '20261130120000_add_team_pairing_match_number';) — only together
--           with the code that writes the column.

-- AlterTable
ALTER TABLE "TeamPairing" ADD COLUMN "matchNumber" INTEGER;

-- Backfill
UPDATE "TeamPairing" AS tp
SET "matchNumber" = numbered.n
FROM (
  SELECT id,
         row_number() OVER (
           PARTITION BY "roundId"
           ORDER BY "koBracketSlot" ASC NULLS LAST, "koMatchNumber" ASC NULLS LAST, "createdAt" ASC, id ASC
         ) AS n
  FROM "TeamPairing"
) AS numbered
WHERE numbered.id = tp.id;

ALTER TABLE "TeamPairing" ALTER COLUMN "matchNumber" SET NOT NULL;
