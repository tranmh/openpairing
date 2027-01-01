-- Score sheets and surveys (docs/plans/score-sheets-dwz-surveys-readability.md).
--
-- Impact: additive. One enum value, five new tables. No row is rewritten.
-- Locks: the foreign keys take a short SHARE ROW EXCLUSIVE lock on Tournament
-- (the new tables are empty).
-- Rollback: drop the five tables; the enum value may stay.

-- AlterEnum
ALTER TYPE "ReminderKind" ADD VALUE 'SURVEY';

-- CreateTable
CREATE TABLE "ScoreSheet" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "gameNo" INTEGER NOT NULL DEFAULT 1,
    "roundNumber" INTEGER NOT NULL,
    "letters" TEXT NOT NULL DEFAULT 'de',
    "moves" JSONB NOT NULL DEFAULT '[]',
    "resultTag" TEXT,
    "publishedAt" TIMESTAMP(3),
    "pgn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScoreSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoreSheetPhoto" (
    "id" TEXT NOT NULL,
    "scoreSheetId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScoreSheetPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Survey" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Survey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurveyParticipant" (
    "surveyId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,

    CONSTRAINT "SurveyParticipant_pkey" PRIMARY KEY ("surveyId","playerId")
);

-- CreateTable
CREATE TABLE "SurveyAnswer" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "answers" JSONB NOT NULL,

    CONSTRAINT "SurveyAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScoreSheet_tournamentId_publishedAt_idx" ON "ScoreSheet"("tournamentId", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ScoreSheet_playerId_gameId_gameNo_key" ON "ScoreSheet"("playerId", "gameId", "gameNo");

-- CreateIndex
CREATE INDEX "ScoreSheetPhoto_scoreSheetId_idx" ON "ScoreSheetPhoto"("scoreSheetId");

-- CreateIndex
CREATE UNIQUE INDEX "Survey_tournamentId_key" ON "Survey"("tournamentId");

-- CreateIndex
CREATE INDEX "SurveyAnswer_surveyId_idx" ON "SurveyAnswer"("surveyId");

-- AddForeignKey
ALTER TABLE "ScoreSheet" ADD CONSTRAINT "ScoreSheet_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoreSheetPhoto" ADD CONSTRAINT "ScoreSheetPhoto_scoreSheetId_fkey" FOREIGN KEY ("scoreSheetId") REFERENCES "ScoreSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Survey" ADD CONSTRAINT "Survey_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyParticipant" ADD CONSTRAINT "SurveyParticipant_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SurveyAnswer" ADD CONSTRAINT "SurveyAnswer_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

