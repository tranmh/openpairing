-- Tournament-start rating snapshot. NULL until R1 is generated, then frozen.
-- See docs/plans/freeze-rating-at-tournament-start.md for the full design.
ALTER TABLE "Player" ADD COLUMN "ratingNationalAtStart" INTEGER,
                     ADD COLUMN "ratingInternationalAtStart" INTEGER;
