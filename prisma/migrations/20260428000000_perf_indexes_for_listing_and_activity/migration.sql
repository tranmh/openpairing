-- Performance indexes for landing/listing/activity hot paths.
--
-- Tournament: composite [status, dateFrom] for the landing query "active
--   tournaments by date desc"; [createdAt] for the activity API; and
--   [status, updatedAt] for the "completed-tournament" activity scan.
-- Round: [status, updatedAt] for the "completed-rounds" activity scan.
--
-- All four are covering reads only; no writes change schema. Postgres holds a
-- ShareLock on the table during plain CREATE INDEX, which blocks writes for
-- the duration. For the current row counts this is a sub-second operation.
-- If/when the tables grow past a few hundred-k rows, switch to
-- CREATE INDEX CONCURRENTLY (run outside a transaction).

CREATE INDEX "Tournament_status_dateFrom_idx" ON "Tournament" ("status", "dateFrom");
CREATE INDEX "Tournament_createdAt_idx" ON "Tournament" ("createdAt");
CREATE INDEX "Tournament_status_updatedAt_idx" ON "Tournament" ("status", "updatedAt");
CREATE INDEX "Round_status_updatedAt_idx" ON "Round" ("status", "updatedAt");
