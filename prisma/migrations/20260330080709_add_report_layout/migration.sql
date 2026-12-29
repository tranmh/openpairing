-- CreateTable
CREATE TABLE "ReportLayout" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "reportType" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "columns" JSONB NOT NULL,
    "fontSize" INTEGER NOT NULL DEFAULT 12,
    "fontFamily" TEXT NOT NULL DEFAULT 'sans-serif',
    "linesPerPage" INTEGER NOT NULL DEFAULT 40,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tournamentId" TEXT NOT NULL,

    CONSTRAINT "ReportLayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReportLayout_tournamentId_idx" ON "ReportLayout"("tournamentId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportLayout_tournamentId_reportType_name_key" ON "ReportLayout"("tournamentId", "reportType", "name");

-- AddForeignKey
ALTER TABLE "ReportLayout" ADD CONSTRAINT "ReportLayout_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
