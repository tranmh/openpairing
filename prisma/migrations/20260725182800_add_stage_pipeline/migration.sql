-- Multi-stage tournament pipeline — Phase 1 (docs/plans/multi-stage-pipeline.md).
-- Fully ADDITIVE: no existing row, column or table is altered destructively.
--
-- Migration impact:
--   Survives: every existing Tournament / Player / Team / Round / Pairing row and
--             all their columns, byte-for-byte. Round's pre-existing
--             UNIQUE (tournamentId, roundNumber) is untouched — round numbering
--             stays continuous and tournament-global across stages.
--   Changes:  two new enum types; three new tables (Stage, StageGroup,
--             StageSlot), empty at CREATE; one new nullable column
--             "Round"."stageId" + FK + index; then the backfill below gives
--             every existing tournament exactly one synthetic stage
--             ('Hauptrunde', index 0, system = tournament.type, status mapped
--             from tournament.status), one StageSlot per player (per TEAM for
--             the three team types) in start-rank order, and stamps every
--             existing Round with that stage id.
--   Lock:     ACCESS EXCLUSIVE on the three brand-new relations only
--             (sub-millisecond, no live contention). ADD COLUMN of a nullable
--             column with no default is metadata-only on PG11+ — no table
--             rewrite of Round. The FK validation scans Round with only NULL
--             values in the new column, so it is trivially satisfied. Backfill
--             takes ROW EXCLUSIVE on Stage/StageSlot/Round; it is bounded
--             (<= 500 players per tournament by design) and runs in seconds at
--             production scale.
--   Rollback: npx prisma migrate resolve --rolled-back 20260725182800_add_stage_pipeline
--             then:
--               ALTER TABLE "Round" DROP COLUMN "stageId";
--               DROP TABLE "StageSlot"; DROP TABLE "StageGroup"; DROP TABLE "Stage";
--               DROP TYPE "StageStatus"; DROP TYPE "StagePairingSystem";
--             Safe: nothing outside the new objects was mutated (stageId was
--             NULL before this migration, so dropping it loses no prior data).

-- CreateEnum
CREATE TYPE "StagePairingSystem" AS ENUM ('SWISS', 'ROUND_ROBIN', 'WAM', 'KNOCKOUT', 'PLACEMENT_BRACKET', 'SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM');

-- CreateEnum
CREATE TYPE "StageStatus" AS ENUM ('PENDING', 'ACTIVE', 'COMPLETED');

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "stageId" TEXT;

-- CreateTable
CREATE TABLE "Stage" (
    "id" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "pairingSystem" "StagePairingSystem" NOT NULL,
    "status" "StageStatus" NOT NULL DEFAULT 'PENDING',
    "rounds" INTEGER NOT NULL DEFAULT 0,
    "config" JSONB NOT NULL DEFAULT '{}',
    "transitionRule" JSONB,
    "isPlayoff" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "parentStageId" TEXT,

    CONSTRAINT "Stage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageGroup" (
    "id" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,

    CONSTRAINT "StageGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageSlot" (
    "id" TEXT NOT NULL,
    "seed" INTEGER NOT NULL,
    "entryRank" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stageId" TEXT NOT NULL,
    "groupId" TEXT,
    "playerId" TEXT,
    "teamId" TEXT,

    CONSTRAINT "StageSlot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Stage_tournamentId_idx" ON "Stage"("tournamentId");

-- CreateIndex
CREATE INDEX "Stage_parentStageId_idx" ON "Stage"("parentStageId");

-- CreateIndex
CREATE UNIQUE INDEX "Stage_tournamentId_index_key" ON "Stage"("tournamentId", "index");

-- CreateIndex
CREATE INDEX "StageGroup_stageId_idx" ON "StageGroup"("stageId");

-- CreateIndex
CREATE UNIQUE INDEX "StageGroup_stageId_index_key" ON "StageGroup"("stageId", "index");

-- CreateIndex
CREATE INDEX "StageSlot_stageId_groupId_idx" ON "StageSlot"("stageId", "groupId");

-- CreateIndex
CREATE INDEX "StageSlot_playerId_idx" ON "StageSlot"("playerId");

-- CreateIndex
CREATE INDEX "StageSlot_teamId_idx" ON "StageSlot"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "StageSlot_stageId_seed_key" ON "StageSlot"("stageId", "seed");

-- CreateIndex
CREATE UNIQUE INDEX "StageSlot_stageId_playerId_key" ON "StageSlot"("stageId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "StageSlot_stageId_teamId_key" ON "StageSlot"("stageId", "teamId");

-- CreateIndex
CREATE INDEX "Round_stageId_idx" ON "Round"("stageId");

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stage" ADD CONSTRAINT "Stage_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Stage" ADD CONSTRAINT "Stage_parentStageId_fkey" FOREIGN KEY ("parentStageId") REFERENCES "Stage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageGroup" ADD CONSTRAINT "StageGroup_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageSlot" ADD CONSTRAINT "StageSlot_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageSlot" ADD CONSTRAINT "StageSlot_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "StageGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageSlot" ADD CONSTRAINT "StageSlot_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageSlot" ADD CONSTRAINT "StageSlot_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- >>> BACKFILL
-- Everything below this marker is hand-written and is re-executed verbatim by
-- src/lib/stages/__tests__/stage-backfill.integration.test.ts (it locates this
-- marker, so do not rename it). Every statement is guarded so a second run is a
-- no-op: the migration is idempotent-safe within one run and across re-runs.
--
-- Ids: gen_random_uuid()::text (built into PostgreSQL 13+). Prisma's cuid()
-- default is client-side only and unavailable in SQL. The columns are plain TEXT
-- so uuid strings coexist with cuids without any type or FK concern.

-- One synthetic stage per tournament: index 0, German default name, pairing
-- system mapped 1:1 from TournamentType (WAM included — the v1 builder never
-- offers WAM, but a WAM tournament must still satisfy "every tournament has a
-- stage"), status mapped SETUP->PENDING / IN_PROGRESS->ACTIVE / COMPLETED->
-- COMPLETED, planned rounds copied from the tournament, terminal stage so
-- transitionRule stays NULL. The CASEs are mirrored in TS by
-- src/lib/stages/mapping.ts (exhaustiveness unit-tested).
INSERT INTO "Stage" (
    "id", "index", "name", "pairingSystem", "status", "rounds", "config",
    "transitionRule", "isPlayoff", "createdAt", "updatedAt", "tournamentId",
    "parentStageId"
)
SELECT
    gen_random_uuid()::text,
    0,
    'Hauptrunde',
    (CASE t."type"
        WHEN 'SWISS'         THEN 'SWISS'
        WHEN 'ROUND_ROBIN'   THEN 'ROUND_ROBIN'
        WHEN 'WAM'           THEN 'WAM'
        WHEN 'KNOCKOUT'      THEN 'KNOCKOUT'
        WHEN 'SWISS_TEAM'    THEN 'SWISS_TEAM'
        WHEN 'RR_TEAM'       THEN 'RR_TEAM'
        WHEN 'KNOCKOUT_TEAM' THEN 'KNOCKOUT_TEAM'
     END)::"StagePairingSystem",
    (CASE t."status"
        WHEN 'SETUP'       THEN 'PENDING'
        WHEN 'IN_PROGRESS' THEN 'ACTIVE'
        WHEN 'COMPLETED'   THEN 'COMPLETED'
     END)::"StageStatus",
    t."rounds",
    '{}'::jsonb,
    NULL::jsonb,
    false,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    t."id",
    NULL
FROM "Tournament" t
WHERE NOT EXISTS (
    SELECT 1 FROM "Stage" s WHERE s."tournamentId" = t."id"
);

-- Individual tournaments: one slot per Player. Seed order = "startingRank" when
-- it has been assigned (it is NOT NULL DEFAULT 0, so 0 means "unset"), else the
-- national/international rating descending, then id as the final deterministic
-- tiebreak. entryRank stays NULL (stage 0 has no predecessor) and groupId NULL
-- (backfilled stages are never grouped).
INSERT INTO "StageSlot" (
    "id", "seed", "entryRank", "createdAt", "stageId", "groupId", "playerId",
    "teamId"
)
SELECT
    gen_random_uuid()::text,
    ROW_NUMBER() OVER (
        PARTITION BY s."id"
        ORDER BY
            (CASE WHEN p."startingRank" > 0 THEN 0 ELSE 1 END) ASC,
            p."startingRank" ASC,
            p."ratingNational" DESC,
            p."ratingInternational" DESC,
            p."id" ASC
    ),
    NULL,
    CURRENT_TIMESTAMP,
    s."id",
    NULL,
    p."id",
    NULL
FROM "Stage" s
JOIN "Tournament" t ON t."id" = s."tournamentId"
JOIN "Player" p ON p."tournamentId" = t."id"
WHERE s."index" = 0
  AND t."type" NOT IN ('SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM')
  AND NOT EXISTS (
      SELECT 1 FROM "StageSlot" sl WHERE sl."stageId" = s."id"
  );

-- Team tournaments: one slot per Team (never per player). Same seed rule on
-- Team."startingRank", falling back to name then id.
INSERT INTO "StageSlot" (
    "id", "seed", "entryRank", "createdAt", "stageId", "groupId", "playerId",
    "teamId"
)
SELECT
    gen_random_uuid()::text,
    ROW_NUMBER() OVER (
        PARTITION BY s."id"
        ORDER BY
            (CASE WHEN tm."startingRank" > 0 THEN 0 ELSE 1 END) ASC,
            tm."startingRank" ASC,
            tm."name" ASC,
            tm."id" ASC
    ),
    NULL,
    CURRENT_TIMESTAMP,
    s."id",
    NULL,
    NULL,
    tm."id"
FROM "Stage" s
JOIN "Tournament" t ON t."id" = s."tournamentId"
JOIN "Team" tm ON tm."tournamentId" = t."id"
WHERE s."index" = 0
  AND t."type" IN ('SWISS_TEAM', 'RR_TEAM', 'KNOCKOUT_TEAM')
  AND NOT EXISTS (
      SELECT 1 FROM "StageSlot" sl WHERE sl."stageId" = s."id"
  );

-- Attach every existing round to its tournament's synthetic stage. Team
-- tournaments share the same Round table (team pairings hang off Round via
-- TeamPairing), so there is no second round model to stamp.
UPDATE "Round" r
SET "stageId" = s."id"
FROM "Stage" s
WHERE s."tournamentId" = r."tournamentId"
  AND s."index" = 0
  AND r."stageId" IS NULL;
