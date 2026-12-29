-- Team leagues (docs/plans/team-leagues.md, Phase 1): the team tiebreak
-- TEAM_BERLIN, the Berlin count ("Berliner Wertung") summed over a team's
-- matches, selectable in a team tournament's tiebreak order.
--
-- Impact: every row survives; no column, default or backfill changes.
-- ALTER TYPE ... ADD VALUE is non-rewriting (no table scan, catalog-only, a
-- brief lock on the type). Rollback: none, forward-fix only (Postgres cannot
-- drop an enum value; the value stays unused if the feature is reverted).
-- Standalone statement, no BEGIN/COMMIT (see 20260527205021).
ALTER TYPE "TiebreakType" ADD VALUE IF NOT EXISTS 'TEAM_BERLIN';
