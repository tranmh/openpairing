-- Audit log for sensitive tournament mutations (rating edits + starting-rank
-- regeneration on running tournaments). See docs/plans for context.

CREATE TYPE "AuditEventType" AS ENUM (
  'RATING_UPDATED_VIA_LIST',
  'RATING_UPDATED_MANUALLY',
  'STARTING_RANK_REGENERATED'
);

CREATE TABLE "TournamentAuditEvent" (
  "id"           TEXT NOT NULL,
  "tournamentId" TEXT NOT NULL,
  "actorUserId"  TEXT NOT NULL,
  "type"         "AuditEventType" NOT NULL,
  "payload"      JSONB NOT NULL,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "TournamentAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TournamentAuditEvent_tournamentId_createdAt_idx"
  ON "TournamentAuditEvent" ("tournamentId", "createdAt");

CREATE INDEX "TournamentAuditEvent_type_idx"
  ON "TournamentAuditEvent" ("type");

ALTER TABLE "TournamentAuditEvent"
  ADD CONSTRAINT "TournamentAuditEvent_tournamentId_fkey"
    FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TournamentAuditEvent"
  ADD CONSTRAINT "TournamentAuditEvent_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
    ON DELETE NO ACTION ON UPDATE CASCADE;
