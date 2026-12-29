-- Underrated-player detector (Performance-vs-Rating Gap). Two derived, nullable
-- columns on RankingEntry plus one leaderboard index. RankingEntry is a derived
-- artifact rewritten wholesale on every ranking refresh, so the columns start
-- NULL and fill on the next rebuild — no backfill here. ADD COLUMN (nullable,
-- no default) is metadata-only (ACCESS EXCLUSIVE for milliseconds); CREATE INDEX
-- takes a brief SHARE lock (blocks writes — only rebuilds write here — not
-- reads). Additive only: no drops, no indexes on Pairing/BoardPairing/Player/
-- RatingListEntry (the rebuild reads existing FK indexes; hot paths gain nothing).
ALTER TABLE "RankingEntry" ADD COLUMN "dwzPerfGap" INTEGER;
ALTER TABLE "RankingEntry" ADD COLUMN "perfGameCount" INTEGER;

CREATE INDEX "RankingEntry_active_dwzPerfGap_idx"
  ON "RankingEntry"("active", "dwzPerfGap" DESC);
