-- Rounds in sections with a format and a weight each, and several games per
-- pairing in round robin and WAM (docs/plans/one-tournament-stages-weights-profile.md, 2).
-- Two new columns with constant defaults: no table rewrite, a short ACCESS
-- EXCLUSIVE lock on "Tournament", no existing row changes its meaning.
-- Rollback: drop both columns.

ALTER TABLE "Tournament" ADD COLUMN "encounterInSchedule" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "roundPhases" TEXT;
