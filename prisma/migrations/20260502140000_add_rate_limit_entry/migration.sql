-- CreateTable
-- Shared, persisted rate-limit counter. Replaces in-process Maps that
-- would be bypassed by multi-instance deploys.
CREATE TABLE "RateLimitEntry" (
  "id"          TEXT NOT NULL,
  "key"         TEXT NOT NULL,
  "count"       INTEGER NOT NULL DEFAULT 0,
  "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "RateLimitEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RateLimitEntry_key_key" ON "RateLimitEntry"("key");

-- CreateIndex
CREATE INDEX "RateLimitEntry_windowStart_idx" ON "RateLimitEntry"("windowStart");
