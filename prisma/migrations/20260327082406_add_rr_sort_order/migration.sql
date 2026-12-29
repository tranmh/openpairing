-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'ARBITER', 'VIEWER');

-- CreateEnum
CREATE TYPE "TournamentType" AS ENUM ('SWISS', 'ROUND_ROBIN', 'SWISS_TEAM', 'RR_TEAM');

-- CreateEnum
CREATE TYPE "TournamentStatus" AS ENUM ('SETUP', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "TimeControlType" AS ENUM ('STANDARD', 'RAPID', 'BLITZ');

-- CreateEnum
CREATE TYPE "SortingDisplay" AS ENUM ('NATIONAL_RATING', 'INTERNATIONAL_RATING', 'INT_THEN_NAT_RATING', 'RATING_MAX', 'NATIONAL_RATING_ONLY', 'INTERNATIONAL_RATING_ONLY');

-- CreateEnum
CREATE TYPE "PairingsAccordingTo" AS ENUM ('GAME_POINTS_1_HALF_0', 'MATCH_POINTS_2_1_0', 'GAME_POINTS_3_1_0');

-- CreateEnum
CREATE TYPE "ColorForHome" AS ENUM ('WHITE', 'BLACK');

-- CreateEnum
CREATE TYPE "RoundStatus" AS ENUM ('PENDING', 'PAIRED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "GameResult" AS ENUM ('WHITE_WIN', 'BLACK_WIN', 'DRAW', 'WHITE_WIN_FORFEIT', 'BLACK_WIN_FORFEIT', 'DOUBLE_FORFEIT', 'BYE', 'HALF_POINT_BYE', 'ZERO_POINT_BYE', 'NOT_PLAYED');

-- CreateEnum
CREATE TYPE "RatingListType" AS ENUM ('FIDE_STANDARD', 'FIDE_RAPID', 'FIDE_BLITZ', 'NATIONAL');

-- CreateEnum
CREATE TYPE "TiebreakType" AS ENUM ('POINTS', 'BUCHHOLZ', 'BUCHHOLZ_CUT1', 'SONNEBORN_BERGER', 'PROGRESSIVE_SCORE', 'FIDE_FINE', 'DIRECT_ENCOUNTER', 'MATCH_POINTS', 'RATING_SUM_OPPONENTS', 'RATING_AVG_OPPONENTS', 'PERFORMANCE', 'PLAYOFF_POINTS', 'GAME_POINTS_PLUS_QUALIFYING', 'MOST_GAMES_AS_BLACK', 'GREATER_NUMBER_OF_VICTORIES', 'KOYA', 'MANUALLY_INPUT', 'ARRANZ_SYSTEM', 'GAMES_DESCENDING', 'RECURSIVE_RATING_PERFORMANCE', 'AVG_RECURSIVE_PERFORMANCE', 'RATING_PERFORMANCE_WITHOUT_TWO', 'SUM_BUCHHOLZ_VARIABLE', 'RESULTS_IN_SAME_POINT_GROUP_MATCH');

-- CreateEnum
CREATE TYPE "CategoryType" AS ENUM ('AGE', 'RATING');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'ARBITER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tournament" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "TournamentType" NOT NULL DEFAULT 'SWISS',
    "status" "TournamentStatus" NOT NULL DEFAULT 'SETUP',
    "remarks" TEXT,
    "organizer" TEXT,
    "website" TEXT,
    "email" TEXT,
    "timeControl" TEXT,
    "timeControlType" "TimeControlType" NOT NULL DEFAULT 'STANDARD',
    "director" TEXT,
    "chiefArbiter" TEXT,
    "chiefArbiterFideId" TEXT,
    "deputyChiefArbiter" TEXT,
    "arbiters" TEXT,
    "federation" TEXT,
    "location" TEXT,
    "rounds" INTEGER NOT NULL DEFAULT 7,
    "boardCount" INTEGER NOT NULL DEFAULT 1,
    "dateFrom" TIMESTAMP(3),
    "dateTo" TIMESTAMP(3),
    "cutoffDate" TIMESTAMP(3),
    "ageGroups" TEXT,
    "ratingMinForRtg0" INTEGER NOT NULL DEFAULT 1000,
    "sortingDisplay" "SortingDisplay" NOT NULL DEFAULT 'NATIONAL_RATING',
    "colorForHome" "ColorForHome" NOT NULL DEFAULT 'WHITE',
    "allBoardsSameColor" BOOLEAN NOT NULL DEFAULT false,
    "pairingsAccordingTo" "PairingsAccordingTo" NOT NULL DEFAULT 'GAME_POINTS_1_HALF_0',
    "ratedFide" BOOLEAN NOT NULL DEFAULT false,
    "ratedNational" BOOLEAN NOT NULL DEFAULT false,
    "pointsForBye" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "matchPointsForBye" INTEGER NOT NULL DEFAULT 0,
    "replays" INTEGER NOT NULL DEFAULT 1,
    "rrSortOrder" TEXT NOT NULL DEFAULT 'rank',
    "sortStartRankAuto" BOOLEAN NOT NULL DEFAULT true,
    "checkBoardOrder" BOOLEAN NOT NULL DEFAULT true,
    "manualPairingAlways" BOOLEAN NOT NULL DEFAULT false,
    "enterResultsExcluded" BOOLEAN NOT NULL DEFAULT false,
    "databaseKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "Tournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Player" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "ratingNational" INTEGER NOT NULL DEFAULT 0,
    "ratingInternational" INTEGER NOT NULL DEFAULT 0,
    "fideId" TEXT,
    "nationalId" TEXT,
    "birthDate" TIMESTAMP(3),
    "federation" TEXT,
    "sex" TEXT,
    "club" TEXT,
    "clubNumber" INTEGER,
    "kFactor" INTEGER,
    "group" TEXT,
    "type" TEXT,
    "startingRank" INTEGER NOT NULL DEFAULT 0,
    "boardNumberPair" INTEGER,
    "rankCorrection" INTEGER,
    "pointsAdd" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "Player_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "startingRank" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamMember" (
    "id" TEXT NOT NULL,
    "boardNumber" INTEGER NOT NULL DEFAULT 0,
    "playerId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,

    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Round" (
    "id" TEXT NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "status" "RoundStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "Round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoundSchedule" (
    "id" TEXT NOT NULL,
    "roundNumber" INTEGER NOT NULL,
    "dateTime" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "RoundSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pairing" (
    "id" TEXT NOT NULL,
    "boardNumber" INTEGER NOT NULL,
    "result" "GameResult" NOT NULL DEFAULT 'NOT_PLAYED',
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "roundId" TEXT NOT NULL,
    "whitePlayerId" TEXT NOT NULL,
    "blackPlayerId" TEXT,

    CONSTRAINT "Pairing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamPairing" (
    "id" TEXT NOT NULL,
    "homeScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "awayScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isForfeit" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "roundId" TEXT NOT NULL,
    "homeTeamId" TEXT NOT NULL,
    "awayTeamId" TEXT,

    CONSTRAINT "TeamPairing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardPairing" (
    "id" TEXT NOT NULL,
    "boardNumber" INTEGER NOT NULL,
    "result" "GameResult" NOT NULL DEFAULT 'NOT_PLAYED',
    "teamPairingId" TEXT NOT NULL,
    "whitePlayerId" TEXT NOT NULL,
    "blackPlayerId" TEXT,

    CONSTRAINT "BoardPairing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TiebreakConfig" (
    "id" TEXT NOT NULL,
    "tiebreakType" "TiebreakType" NOT NULL,
    "priority" INTEGER NOT NULL,
    "parameters" JSONB,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "TiebreakConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryConfig" (
    "id" TEXT NOT NULL,
    "type" "CategoryType" NOT NULL,
    "name" TEXT NOT NULL,
    "maxValue" INTEGER NOT NULL,
    "priority" INTEGER NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "CategoryConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExcludedRound" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,

    CONSTRAINT "ExcludedRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatingList" (
    "id" TEXT NOT NULL,
    "type" "RatingListType" NOT NULL,
    "validityPeriod" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "playerCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RatingList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatingListEntry" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "rating" INTEGER NOT NULL DEFAULT 0,
    "fideId" TEXT,
    "nationalId" TEXT,
    "birthDate" TEXT,
    "federation" TEXT,
    "sex" TEXT,
    "club" TEXT,
    "kFactor" INTEGER,
    "ratingListId" TEXT NOT NULL,

    CONSTRAINT "RatingListEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Tournament_createdById_idx" ON "Tournament"("createdById");

-- CreateIndex
CREATE INDEX "Tournament_status_idx" ON "Tournament"("status");

-- CreateIndex
CREATE INDEX "Player_tournamentId_idx" ON "Player"("tournamentId");

-- CreateIndex
CREATE INDEX "Player_fideId_idx" ON "Player"("fideId");

-- CreateIndex
CREATE INDEX "Player_nationalId_idx" ON "Player"("nationalId");

-- CreateIndex
CREATE INDEX "Player_name_idx" ON "Player"("name");

-- CreateIndex
CREATE INDEX "Team_tournamentId_idx" ON "Team"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "TeamMember_playerId_key" ON "TeamMember"("playerId");

-- CreateIndex
CREATE INDEX "TeamMember_teamId_idx" ON "TeamMember"("teamId");

-- CreateIndex
CREATE INDEX "Round_tournamentId_idx" ON "Round"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "Round_tournamentId_roundNumber_key" ON "Round"("tournamentId", "roundNumber");

-- CreateIndex
CREATE UNIQUE INDEX "RoundSchedule_tournamentId_roundNumber_key" ON "RoundSchedule"("tournamentId", "roundNumber");

-- CreateIndex
CREATE INDEX "Pairing_roundId_idx" ON "Pairing"("roundId");

-- CreateIndex
CREATE INDEX "Pairing_whitePlayerId_idx" ON "Pairing"("whitePlayerId");

-- CreateIndex
CREATE INDEX "Pairing_blackPlayerId_idx" ON "Pairing"("blackPlayerId");

-- CreateIndex
CREATE INDEX "TeamPairing_roundId_idx" ON "TeamPairing"("roundId");

-- CreateIndex
CREATE INDEX "BoardPairing_teamPairingId_idx" ON "BoardPairing"("teamPairingId");

-- CreateIndex
CREATE INDEX "TiebreakConfig_tournamentId_idx" ON "TiebreakConfig"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "TiebreakConfig_tournamentId_priority_key" ON "TiebreakConfig"("tournamentId", "priority");

-- CreateIndex
CREATE INDEX "CategoryConfig_tournamentId_idx" ON "CategoryConfig"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryConfig_tournamentId_type_name_key" ON "CategoryConfig"("tournamentId", "type", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ExcludedRound_playerId_roundId_key" ON "ExcludedRound"("playerId", "roundId");

-- CreateIndex
CREATE INDEX "RatingList_type_idx" ON "RatingList"("type");

-- CreateIndex
CREATE INDEX "RatingListEntry_ratingListId_idx" ON "RatingListEntry"("ratingListId");

-- CreateIndex
CREATE INDEX "RatingListEntry_name_idx" ON "RatingListEntry"("name");

-- CreateIndex
CREATE INDEX "RatingListEntry_fideId_idx" ON "RatingListEntry"("fideId");

-- CreateIndex
CREATE INDEX "RatingListEntry_nationalId_idx" ON "RatingListEntry"("nationalId");

-- AddForeignKey
ALTER TABLE "Tournament" ADD CONSTRAINT "Tournament_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoundSchedule" ADD CONSTRAINT "RoundSchedule_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pairing" ADD CONSTRAINT "Pairing_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pairing" ADD CONSTRAINT "Pairing_whitePlayerId_fkey" FOREIGN KEY ("whitePlayerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pairing" ADD CONSTRAINT "Pairing_blackPlayerId_fkey" FOREIGN KEY ("blackPlayerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPairing" ADD CONSTRAINT "TeamPairing_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPairing" ADD CONSTRAINT "TeamPairing_homeTeamId_fkey" FOREIGN KEY ("homeTeamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamPairing" ADD CONSTRAINT "TeamPairing_awayTeamId_fkey" FOREIGN KEY ("awayTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardPairing" ADD CONSTRAINT "BoardPairing_teamPairingId_fkey" FOREIGN KEY ("teamPairingId") REFERENCES "TeamPairing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardPairing" ADD CONSTRAINT "BoardPairing_whitePlayerId_fkey" FOREIGN KEY ("whitePlayerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardPairing" ADD CONSTRAINT "BoardPairing_blackPlayerId_fkey" FOREIGN KEY ("blackPlayerId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TiebreakConfig" ADD CONSTRAINT "TiebreakConfig_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryConfig" ADD CONSTRAINT "CategoryConfig_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExcludedRound" ADD CONSTRAINT "ExcludedRound_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExcludedRound" ADD CONSTRAINT "ExcludedRound_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatingListEntry" ADD CONSTRAINT "RatingListEntry_ratingListId_fkey" FOREIGN KEY ("ratingListId") REFERENCES "RatingList"("id") ON DELETE CASCADE ON UPDATE CASCADE;
