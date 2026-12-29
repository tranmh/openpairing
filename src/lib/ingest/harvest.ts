// Backfill + incremental harvester for ENUMERATE feeds. Two modes of one flow:
//   - Backfill (backfillDone = false): enumerate the source over a date window
//     (default: start of the current year → now) and import everything found.
//   - Incremental (backfillDone = true): enumerate only events newer than the
//     stored watermark (lastSyncCursor) and import the new ones.
// Both reuse the idempotent syncSingleTournament, so re-runs never duplicate and
// never clobber locally-edited imports. The watermark advances to the newest
// startsAt observed.
//
// Politeness: enumeration is one bounded page per tick (connector `limit`), and
// feeds are only polled once per intervalMinutes — we never hammer a source.
// When a page hits the cap we log it (no silent truncation) so an operator can
// shorten the interval / narrow the window rather than silently miss events.

import { db } from "@/lib/db";
import { getConnector } from "@/lib/ingest/registry";
import { resolveFeedOwnerId } from "@/lib/ingest/service-user";
import { syncSingleTournament, type FeedSyncAction } from "@/lib/ingest/sync";
import type { IngestFeed } from "@/generated/prisma/client";
import type { IngestSourceId } from "@/lib/ingest/types";

const HARVEST_PAGE_LIMIT = 200;

export interface HarvestSummary {
  mode: "backfill" | "incremental";
  listed: number;
  created: number;
  skipped: number;
  refreshed: number;
  conflict: number;
  error: number;
  cappedAtLimit: boolean;
}

/** First instant of the current year (UTC) — the default backfill window start. */
export function startOfCurrentYear(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
}

/**
 * Harvest one ENUMERATE feed (backfill or incremental) and advance its
 * watermark. Updates the feed's bookkeeping columns. Returns a per-action
 * summary; never throws for expected per-tournament failures.
 */
export async function runFeedHarvest(
  feed: IngestFeed,
  now: Date,
  log: (line: string) => void = () => {},
): Promise<HarvestSummary> {
  const incremental = feed.backfillDone;
  const summary: HarvestSummary = {
    mode: incremental ? "incremental" : "backfill",
    listed: 0,
    created: 0,
    skipped: 0,
    refreshed: 0,
    conflict: 0,
    error: 0,
    cappedAtLimit: false,
  };

  const connector = getConnector(feed.source as IngestSourceId);
  if (!connector?.list) {
    summary.error += 1;
    log(`feed ${feed.id}: source ${feed.source} does not support enumeration`);
    await touchFeedError(feed.id, `source ${feed.source} not enumerable`);
    return summary;
  }

  const since = incremental
    ? feed.lastSyncCursor
      ? new Date(feed.lastSyncCursor)
      : undefined
    : startOfCurrentYear(now);
  const until = feed.backfillUntil ?? undefined;

  let refs;
  try {
    const listed = await connector.list({
      seed: feed.ref,
      since,
      until,
      limit: HARVEST_PAGE_LIMIT,
    });
    refs = listed.refs;
  } catch (err) {
    summary.error += 1;
    const message = err instanceof Error ? err.message : String(err);
    log(`feed ${feed.id}: enumeration failed: ${message}`);
    await touchFeedError(feed.id, message);
    return summary;
  }

  summary.listed = refs.length;
  summary.cappedAtLimit = refs.length >= HARVEST_PAGE_LIMIT;
  if (summary.cappedAtLimit) {
    log(
      `feed ${feed.id}: enumeration hit the ${HARVEST_PAGE_LIMIT}-item cap — ` +
        `shorten intervalMinutes or narrow the window to avoid missing events`,
    );
  }

  const ownerUserId = await resolveFeedOwnerId(feed.ownerUserId);
  const visibility = feed.publishOnIngest ? "PUBLISHED" : "DRAFT";

  let newestSeen: Date | undefined = since;
  for (const ref of refs) {
    const result = await syncSingleTournament({
      source: feed.source as IngestSourceId,
      externalRef: ref.externalRef,
      ownerUserId,
      visibility,
      normalizeOptions: { ratedFide: feed.ratedFide, ratedNational: feed.ratedNational },
      log,
    });
    summary[result.action satisfies FeedSyncAction] += 1;
    if (ref.startsAt && (!newestSeen || ref.startsAt > newestSeen)) {
      newestSeen = ref.startsAt;
    }
  }

  await db.ingestFeed
    .update({
      where: { id: feed.id },
      data: {
        lastPolledAt: now,
        lastSyncCursor: newestSeen ? newestSeen.toISOString() : feed.lastSyncCursor,
        // One bounded page per tick completes this window; flip to incremental.
        backfillDone: true,
        lastError: summary.error > 0 ? `${summary.error} item(s) failed` : null,
      },
    })
    .catch((e) => console.warn("[Ingest] harvest bookkeeping update failed:", e));

  log(
    `feed ${feed.id} harvest (${summary.mode}): listed=${summary.listed} created=${summary.created} ` +
      `refreshed=${summary.refreshed} skipped=${summary.skipped} conflict=${summary.conflict} error=${summary.error}`,
  );
  return summary;
}

async function touchFeedError(feedId: string, message: string): Promise<void> {
  await db.ingestFeed
    .update({ where: { id: feedId }, data: { lastPolledAt: new Date(), lastError: message } })
    .catch(() => {});
}
