-- CreateTable
CREATE TABLE "Club" (
    "id"          TEXT             NOT NULL,
    "slug"        TEXT             NOT NULL,
    "name"        TEXT             NOT NULL,
    "clubKey"     TEXT             NOT NULL,
    "federation"  TEXT,
    "zps"         TEXT,
    "postalCode"  TEXT,
    "city"        TEXT,
    "state"       TEXT,
    "latitude"    DOUBLE PRECISION,
    "longitude"   DOUBLE PRECISION,
    "memberCount" INTEGER          NOT NULL DEFAULT 0,
    "avgDwz"      INTEGER,
    "topDwz"      INTEGER,
    "avgElo"      INTEGER,
    "topElo"      INTEGER,
    "computedAt"  TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Club_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Club_slug_key" ON "Club"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Club_clubKey_key" ON "Club"("clubKey");

-- CreateIndex
CREATE INDEX "Club_clubKey_idx" ON "Club"("clubKey");

-- CreateIndex
CREATE INDEX "Club_city_idx" ON "Club"("city");

-- CreateIndex
CREATE INDEX "Club_postalCode_idx" ON "Club"("postalCode");

-- CreateIndex
CREATE INDEX "Club_memberCount_idx" ON "Club"("memberCount");
