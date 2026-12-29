-- Additive: cross-process rating-list sync lease (single fixed-id row,
-- expiry-based takeover). No existing data touched.
CREATE TABLE "SyncLease" (
    "id" TEXT NOT NULL,
    "holder" TEXT NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncLease_pkey" PRIMARY KEY ("id")
);
