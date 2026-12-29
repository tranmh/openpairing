// Source-connector abstraction for the tournament publishing hub. Every
// external source (TRF-URL, Lichess, chess-results, OpenPairing-JSON) implements
// TournamentConnector so the sync engine treats them uniformly. All connectors
// normalize to one of the two reconstruction shapes the app already persists
// (TrfImportInput or a backup bundle) — no third model.

import type { TrfImportInput } from "@/lib/trf/transform";

export type IngestSourceId =
  | "TRF_URL"
  | "LICHESS"
  | "CHESS_RESULTS"
  | "OPENPAIRING_JSON";

/** A stable pointer to one tournament within a source. */
export interface SourceRef {
  source: IngestSourceId;
  /** Stable id within the source (dedup key half): URL, lichess swiss id, etc. */
  externalRef: string;
  /** Resolved URL the connector should fetch (may equal externalRef). */
  fetchUrl?: string;
  title?: string;
  startsAt?: Date;
}

export interface RawTournament {
  bytes: string;
  /** sha256 of `bytes` — drives the no-op skip on re-sync. */
  contentHash: string;
  /** Optional upstream version/etag (e.g. Last-Modified). */
  sourceRevision?: string | null;
}

/** Options that flow into normalization (rated flags, type override). */
export interface NormalizeOptions {
  ratedFide?: boolean;
  ratedNational?: boolean;
  fallbackName?: string;
  typeOverride?: "SWISS" | "ROUND_ROBIN";
}

export type NormalizedTournament =
  | { kind: "trf-input"; input: TrfImportInput }
  // Reserved for the OpenPairing-JSON / backup connector (Phase 4).
  | { kind: "backup"; data: unknown };

export interface ListOptions {
  since?: Date;
  until?: Date;
  /** Opaque resume token for paginated enumeration. */
  cursor?: string;
  /** Enumeration seed from the feed (e.g. a Lichess team id). */
  seed?: string;
  /** Soft cap on refs returned per call (politeness). */
  limit?: number;
}

export interface ListResult {
  refs: SourceRef[];
  /** Present when more pages remain (backfill resume point). */
  nextCursor?: string;
}

export interface TournamentConnector {
  readonly source: IngestSourceId;
  /** Whether list() is supported — false for per-URL-only sources (chess-results). */
  readonly canEnumerate: boolean;

  /** Pull raw bytes for one tournament (guarded fetch under the hood). */
  fetch(ref: SourceRef): Promise<RawTournament>;

  /** Pure transform of raw bytes → a persistable shape. Never throws on bad data. */
  normalize(
    raw: RawTournament,
    ref: SourceRef,
    options: NormalizeOptions,
  ): Promise<NormalizedTournament> | NormalizedTournament;

  /** Enumerate tournaments in a date range (backfill/incremental). Optional. */
  list?(options: ListOptions): Promise<ListResult>;
}
