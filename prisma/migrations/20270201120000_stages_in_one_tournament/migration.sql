-- Further stages belong to their main tournament (docs/plans/one-tournament-stages-weights-profile.md).
-- Only the link table changes shape, and the public address of the stages;
-- no player, round or result is touched. Short ACCESS EXCLUSIVE lock on
-- "TournamentFollowUp" (one row per further stage), row locks on the stages.

ALTER TABLE "TournamentFollowUp" ADD COLUMN "mainId" TEXT,
ADD COLUMN "number" INTEGER,
ADD COLUMN "formerSlug" TEXT,
ADD COLUMN "boardOffset" INTEGER;

-- The root of every stage, its depth, and its number in play order (the first stage is 1).
WITH RECURSIVE tree AS (
  SELECT f."targetId", f."sourceId" AS main, 1 AS depth, ARRAY[f."position"] AS path, f."id"
  FROM "TournamentFollowUp" f
  WHERE NOT EXISTS (SELECT 1 FROM "TournamentFollowUp" p WHERE p."targetId" = f."sourceId")
  UNION ALL
  SELECT f."targetId", t.main, t.depth + 1, t.path || f."position", f."id"
  FROM "TournamentFollowUp" f JOIN tree t ON f."sourceId" = t."targetId"
), numbered AS (
  SELECT "targetId", main, 1 + ROW_NUMBER() OVER (PARTITION BY main ORDER BY depth, path, "id") AS n FROM tree
)
UPDATE "TournamentFollowUp" f SET "mainId" = n.main, "number" = n.n FROM numbered n WHERE n."targetId" = f."targetId";

-- A ring of stages has no root (the app cannot make one): such links say nothing.
DELETE FROM "TournamentFollowUp" WHERE "mainId" IS NULL;

UPDATE "TournamentFollowUp" f SET "formerSlug" = t."publicSlug" FROM "Tournament" t WHERE t."id" = f."targetId";

UPDATE "Tournament" s SET "publicSlug" = m."publicSlug" || '~' || f."number"
FROM "TournamentFollowUp" f JOIN "Tournament" m ON m."id" = f."mainId"
WHERE s."id" = f."targetId" AND m."publicSlug" IS NOT NULL;

ALTER TABLE "TournamentFollowUp" ALTER COLUMN "mainId" SET NOT NULL,
ALTER COLUMN "number" SET NOT NULL;

CREATE UNIQUE INDEX "TournamentFollowUp_formerSlug_key" ON "TournamentFollowUp"("formerSlug");
CREATE UNIQUE INDEX "TournamentFollowUp_mainId_number_key" ON "TournamentFollowUp"("mainId", "number");

ALTER TABLE "TournamentFollowUp" ADD CONSTRAINT "TournamentFollowUp_mainId_fkey" FOREIGN KEY ("mainId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
