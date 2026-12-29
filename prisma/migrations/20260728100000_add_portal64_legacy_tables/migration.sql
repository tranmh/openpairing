-- Portal64 legacy DWZ archive (WP1 of docs/plans/portal64-legacy-dwz-migration.md).
--
-- Purely additive: five brand-new read-only tables holding the retired
-- Portal64 MySQL stack (mvdsb + portal64_bdw, ~14 years of DSB evaluations).
-- No existing table is altered and no data is backfilled here — the tables are
-- populated once by scripts/import-portal64-dump.ts.
--
-- Survives: everything. Changes: nothing existing. Locks: CREATE TABLE /
-- CREATE INDEX on empty new relations only (ACCESS EXCLUSIVE on tables nobody
-- can reference yet, milliseconds). Rollback: DROP TABLE "LegacyDwzGame",
-- "LegacyDwzEvaluation", "LegacyMembership", "LegacyPerson",
-- "LegacyDwzTournament";

-- CreateTable
CREATE TABLE "LegacyPerson" (
    "id" TEXT NOT NULL,
    "pkz" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "vorname" TEXT,
    "birthYear" INTEGER,
    "sex" TEXT,
    "title" TEXT,
    "nation" TEXT,
    "fideId" TEXT,

    CONSTRAINT "LegacyPerson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyDwzTournament" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER NOT NULL,
    "tcode" TEXT,
    "name" TEXT NOT NULL,
    "organisationVkz" TEXT,
    "rounds" INTEGER,
    "finishedOn" TIMESTAMP(3),
    "computedOn" TIMESTAMP(3),

    CONSTRAINT "LegacyDwzTournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyDwzEvaluation" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER NOT NULL,
    "pkz" TEXT NOT NULL,
    "dwzOld" INTEGER NOT NULL,
    "dwzOldIndex" INTEGER NOT NULL,
    "dwzNew" INTEGER NOT NULL,
    "dwzNewIndex" INTEGER NOT NULL,
    "games" INTEGER NOT NULL,
    "unratedGames" INTEGER,
    "points" DOUBLE PRECISION NOT NULL,
    "we" DOUBLE PRECISION,
    "eCoefficient" INTEGER,
    "achievement" DOUBLE PRECISION,
    "level" INTEGER,
    "observedAt" TIMESTAMP(3),
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "LegacyDwzEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyDwzGame" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER NOT NULL,
    "round" INTEGER,
    "board" INTEGER,
    "whitePkz" TEXT,
    "blackPkz" TEXT,
    "result" TEXT NOT NULL,
    "pointsWhite" DOUBLE PRECISION,
    "pointsBlack" DOUBLE PRECISION,
    "playedOn" TIMESTAMP(3),
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "LegacyDwzGame_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyMembership" (
    "id" TEXT NOT NULL,
    "legacyId" INTEGER NOT NULL,
    "pkz" TEXT NOT NULL,
    "clubVkz" TEXT NOT NULL,
    "spielernummer" TEXT,
    "von" TIMESTAMP(3),
    "bis" TIMESTAMP(3),

    CONSTRAINT "LegacyMembership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LegacyPerson_pkz_key" ON "LegacyPerson"("pkz");

-- CreateIndex
CREATE INDEX "LegacyPerson_name_idx" ON "LegacyPerson"("name");

-- CreateIndex
CREATE INDEX "LegacyPerson_fideId_idx" ON "LegacyPerson"("fideId");

-- CreateIndex
CREATE UNIQUE INDEX "LegacyDwzTournament_legacyId_key" ON "LegacyDwzTournament"("legacyId");

-- CreateIndex
CREATE INDEX "LegacyDwzTournament_tcode_idx" ON "LegacyDwzTournament"("tcode");

-- CreateIndex
CREATE INDEX "LegacyDwzTournament_organisationVkz_idx" ON "LegacyDwzTournament"("organisationVkz");

-- CreateIndex
CREATE INDEX "LegacyDwzTournament_finishedOn_idx" ON "LegacyDwzTournament"("finishedOn");

-- CreateIndex
CREATE UNIQUE INDEX "LegacyDwzEvaluation_legacyId_key" ON "LegacyDwzEvaluation"("legacyId");

-- CreateIndex
CREATE INDEX "LegacyDwzEvaluation_pkz_observedAt_idx" ON "LegacyDwzEvaluation"("pkz", "observedAt");

-- CreateIndex
CREATE INDEX "LegacyDwzEvaluation_tournamentId_idx" ON "LegacyDwzEvaluation"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "LegacyDwzGame_legacyId_key" ON "LegacyDwzGame"("legacyId");

-- CreateIndex
CREATE INDEX "LegacyDwzGame_tournamentId_round_board_idx" ON "LegacyDwzGame"("tournamentId", "round", "board");

-- CreateIndex
CREATE INDEX "LegacyDwzGame_whitePkz_idx" ON "LegacyDwzGame"("whitePkz");

-- CreateIndex
CREATE INDEX "LegacyDwzGame_blackPkz_idx" ON "LegacyDwzGame"("blackPkz");

-- CreateIndex
CREATE UNIQUE INDEX "LegacyMembership_legacyId_key" ON "LegacyMembership"("legacyId");

-- CreateIndex
CREATE INDEX "LegacyMembership_pkz_idx" ON "LegacyMembership"("pkz");

-- CreateIndex
CREATE INDEX "LegacyMembership_clubVkz_idx" ON "LegacyMembership"("clubVkz");

-- AddForeignKey
ALTER TABLE "LegacyDwzEvaluation" ADD CONSTRAINT "LegacyDwzEvaluation_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "LegacyDwzTournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegacyDwzGame" ADD CONSTRAINT "LegacyDwzGame_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "LegacyDwzTournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
