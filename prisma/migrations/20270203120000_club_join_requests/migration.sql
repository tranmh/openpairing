-- Requests to join a club. A new, empty table: no existing row changes, no
-- lock on a table in use beyond the two foreign keys. Rollback: drop the
-- table, then the type.
CREATE TYPE "ClubJoinStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

CREATE TABLE "ClubJoinRequest" (
    "id" TEXT NOT NULL,
    "message" TEXT,
    "status" "ClubJoinStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "clubId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "ClubJoinRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ClubJoinRequest_userId_idx" ON "ClubJoinRequest"("userId");

CREATE UNIQUE INDEX "ClubJoinRequest_clubId_userId_key" ON "ClubJoinRequest"("clubId", "userId");

ALTER TABLE "ClubJoinRequest" ADD CONSTRAINT "ClubJoinRequest_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "LeagueClub"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ClubJoinRequest" ADD CONSTRAINT "ClubJoinRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
