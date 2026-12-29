-- Add GameResult.DRAW_FORFEIT ("kampfloses Remis", Swiss-Manager "½K-½K"):
-- both players are credited the draw value, but the game was not played, so
-- it counts as a forfeit for tiebreaks, DWZ, FIDE rating reports and norms.
--
-- Additive only: no existing row changes, no table rewrite. ALTER TYPE ...
-- ADD VALUE takes a brief lock on the type only. Postgres cannot drop an enum
-- value, so rollback = leave the value unused (forward-fix only).

-- AlterEnum
ALTER TYPE "GameResult" ADD VALUE 'DRAW_FORFEIT';
