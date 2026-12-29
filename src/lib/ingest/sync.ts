// Idempotent ingest sync engine. Given a feed (or a single source ref), fetch
// the tournament, dedup on (externalSource, externalRef), and:
//   - not found            → create once
//   - unchanged hash       → skip (no-op)
//   - changed, not edited  → refresh children in place
//   - changed, locally edited (updatedAt > lastSyncedAt) → do NOT overwrite
// This keeps cron re-runs safe: an arbiter's edits to an ingested tournament are
// never clobbered.

import { db } from "@/lib/db";
import { getConnector } from "@/lib/ingest/registry";
import { persistTrfImportInput, refreshTrfImportInput } from "@/lib/ingest/persist";
import { resolveFeedOwnerId } from "@/lib/ingest/service-user";
import { IngestNormalizeError } from "@/lib/ingest/errors";
import type { IngestSourceId, NormalizeOptions, SourceRef } from "@/lib/ingest/types";
import type { IngestFeed } from "@/generated/prisma/client";

export type FeedSyncAction =
  | "created"
  | "skipped"
  | "refreshed"
  | "conflict"
  | "error";

export interface FeedSyncResult {
  action: FeedSyncAction;
  externalRef: string;
  tournamentId?: string;
  message?: string;
}

export interface SyncSingleParams {
  source: IngestSourceId;
  externalRef: string;
  ownerUserId: string;
  visibility: "DRAFT" | "PUBLISHED";
  normalizeOptions: NormalizeOptions;
  log?: (line: string) => void;
}

/**
 * Sync one tournament by (source, externalRef). Pure w.r.t. feed bookkeeping —
 * callers update the IngestFeed row. Never throws for expected failures
 * (fetch/normalize); returns an "error" result instead so a batch keeps going.
 */
export async function syncSingleTournament(
  params: SyncSingleParams,
): Promise<FeedSyncResult> {
  const { source, externalRef, ownerUserId, visibility, normalizeOptions } = params;
  const log = params.log ?? (() => {});

  const connector = getConnector(source);
  if (!connector) {
    return { action: "error", externalRef, message: `no connector for source ${source}` };
  }

  const ref: SourceRef = { source, externalRef };

  let raw;
  try {
    raw = await connector.fetch(ref);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`fetch failed for ${externalRef}: ${message}`);
    return { action: "error", externalRef, message };
  }

  const existing = await db.tournament.findUnique({
    where: { externalSource_externalRef: { externalSource: source, externalRef } },
    select: { id: true, sourceContentHash: true, updatedAt: true, lastSyncedAt: true, checkedOutAt: true },
  });

  // Run on a laptop with the offline app (checked out): the laptop is the one
  // writer until its check-in (docs/plans/offline-single-binary.md, Phase 3a).
  if (existing?.checkedOutAt) {
    log(`checked out (run offline, not overwriting): ${externalRef}`);
    return { action: "conflict", externalRef, tournamentId: existing.id, message: "tournament is checked out to the offline app" };
  }

  // Unchanged → cheap no-op.
  if (existing && existing.sourceContentHash === raw.contentHash) {
    log(`unchanged: ${externalRef}`);
    return { action: "skipped", externalRef, tournamentId: existing.id };
  }

  // Changed but locally edited → refuse to overwrite.
  if (existing) {
    const editedSince = existing.lastSyncedAt
      ? existing.updatedAt.getTime() > existing.lastSyncedAt.getTime()
      : true;
    if (editedSince) {
      log(`conflict (locally edited, not overwriting): ${externalRef}`);
      return {
        action: "conflict",
        externalRef,
        tournamentId: existing.id,
        message: "tournament was locally edited since last sync",
      };
    }
  }

  // (Re)normalize the payload.
  let normalized;
  try {
    normalized = await connector.normalize(raw, ref, normalizeOptions);
  } catch (err) {
    if (err instanceof IngestNormalizeError) {
      log(`normalize rejected ${externalRef}: ${err.code}${err.detailCode ? `/${err.detailCode}` : ""}`);
      return { action: "error", externalRef, message: `${err.code}: ${err.message}` };
    }
    throw err;
  }

  if (normalized.kind !== "trf-input") {
    // backup-shape (OpenPairing-JSON) lands in Phase 4.
    return { action: "error", externalRef, message: `unsupported normalized kind: ${normalized.kind}` };
  }

  if (existing) {
    const result = await refreshTrfImportInput(existing.id, normalized.input, {
      sourceContentHash: raw.contentHash,
    });
    log(`refreshed: ${externalRef} → ${result.id}`);
    return { action: "refreshed", externalRef, tournamentId: result.id };
  }

  const result = await persistTrfImportInput(normalized.input, {
    createdById: ownerUserId,
    visibility,
    externalSource: source,
    externalRef,
    sourceContentHash: raw.contentHash,
  });
  log(`created: ${externalRef} → ${result.id}`);
  return { action: "created", externalRef, tournamentId: result.id };
}

/**
 * Run one feed's sync (SINGLE mode) and update its bookkeeping columns.
 * ENUMERATE mode is handled by the Phase 4 backfill harvester.
 */
export async function runFeedSync(
  feed: IngestFeed,
  log: (line: string) => void = () => {},
): Promise<FeedSyncResult> {
  if (feed.mode !== "SINGLE") {
    log(`feed ${feed.id} mode ${feed.mode} not supported yet (enumerate = Phase 4)`);
    return { action: "skipped", externalRef: feed.ref, message: "enumerate mode not implemented" };
  }

  const ownerUserId = await resolveFeedOwnerId(feed.ownerUserId);
  const result = await syncSingleTournament({
    // Feed sources are validated to the 4 connector-backed values; an
    // unexpected value (e.g. MANUAL_UPLOAD) falls through to "no connector".
    source: feed.source as IngestSourceId,
    externalRef: feed.ref,
    ownerUserId,
    visibility: feed.publishOnIngest ? "PUBLISHED" : "DRAFT",
    normalizeOptions: { ratedFide: feed.ratedFide, ratedNational: feed.ratedNational },
    log,
  });

  await db.ingestFeed
    .update({
      where: { id: feed.id },
      data: {
        lastPolledAt: new Date(),
        lastError: result.action === "error" ? (result.message ?? "error") : null,
      },
    })
    .catch((e) => console.warn("[Ingest] feed bookkeeping update failed:", e));

  return result;
}
