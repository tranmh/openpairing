-- Phase 0 of returning-player-to-player-account plan: rename UserRole VIEWER → PLAYER.
-- Pure semantic rename. Postgres-supported, lossless, no behavior change.
ALTER TYPE "UserRole" RENAME VALUE 'VIEWER' TO 'PLAYER';
