// Lichess connector. Lichess publishes each Swiss tournament as a FIDE TRF at
// https://lichess.org/swiss/{id}.trf, so fetch/normalize reuse the TRF pipeline
// verbatim. Enumeration lists a team's Swiss events via the public JSON API
// (https://lichess.org/api/team/{teamId}/swiss, newest-first ndjson) — used by
// the Phase 4 backfill/incremental harvester.

import { fetchText } from "@/lib/ingest/fetch-guarded";
import { normalizeTrfText } from "@/lib/ingest/trf-normalize";
import { sha256 } from "@/lib/ingest/hash";
import { IngestNormalizeError } from "@/lib/ingest/errors";
import type {
  TournamentConnector,
  SourceRef,
  RawTournament,
  NormalizeOptions,
  NormalizedTournament,
  ListOptions,
  ListResult,
} from "@/lib/ingest/types";

const LICHESS_ORIGIN = "https://lichess.org";

/** Build the TRF export URL for a Lichess Swiss id. */
export function lichessSwissTrfUrl(swissId: string): string {
  return `${LICHESS_ORIGIN}/swiss/${encodeURIComponent(swissId)}.trf`;
}

interface LichessSwiss {
  id: string;
  name?: string;
  startsAt?: string | number;
}

/** Parse newline-delimited JSON, tolerating blank lines. */
function parseNdjson(text: string): LichessSwiss[] {
  const out: LichessSwiss[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as LichessSwiss);
    } catch {
      // Skip malformed lines rather than abort the whole enumeration.
    }
  }
  return out;
}

export const lichessConnector: TournamentConnector = {
  source: "LICHESS",
  canEnumerate: true,

  async fetch(ref: SourceRef): Promise<RawTournament> {
    const url = ref.fetchUrl ?? lichessSwissTrfUrl(ref.externalRef);
    const res = await fetchText(url, { accept: "text/plain, */*" });
    return {
      bytes: res.text,
      contentHash: sha256(res.text),
      sourceRevision: res.lastModified,
    };
  },

  normalize(
    raw: RawTournament,
    _ref: SourceRef,
    options: NormalizeOptions,
  ): NormalizedTournament {
    const result = normalizeTrfText(raw.bytes, {
      ratedFide: options.ratedFide ?? false,
      ratedNational: options.ratedNational ?? false,
      fallbackName: options.fallbackName,
      typeOverride: options.typeOverride,
    });
    if (!result.ok) {
      if (result.stage === "parse") {
        throw new IngestNormalizeError(
          "PARSE_FAILED",
          result.messages.join("; ") || "Lichess TRF parse failed",
        );
      }
      throw new IngestNormalizeError(
        "UNSUPPORTED_STRUCTURE",
        result.message ?? "unsupported Lichess TRF structure",
        result.code,
      );
    }
    return { kind: "trf-input", input: result.input };
  },

  async list(options: ListOptions): Promise<ListResult> {
    const teamId = options.seed;
    if (!teamId) {
      throw new Error("Lichess enumeration requires a team id (feed.ref)");
    }
    const max = options.limit ?? 100;
    const url = `${LICHESS_ORIGIN}/api/team/${encodeURIComponent(teamId)}/swiss?max=${max}`;
    const res = await fetchText(url, { accept: "application/x-ndjson, application/json" });
    const swiss = parseNdjson(res.text);

    const refs: SourceRef[] = [];
    for (const s of swiss) {
      if (!s.id) continue;
      const startsAt = s.startsAt != null ? new Date(s.startsAt) : undefined;
      // Date-range filter (the API returns newest-first; we filter client-side).
      if (options.since && startsAt && startsAt < options.since) continue;
      if (options.until && startsAt && startsAt > options.until) continue;
      refs.push({
        source: "LICHESS",
        externalRef: s.id,
        fetchUrl: lichessSwissTrfUrl(s.id),
        title: s.name,
        startsAt,
      });
    }
    // Single-page enumeration for now (Lichess `max` caps the window); the
    // Phase 4 harvester paginates via startsAt watermark, not an opaque cursor.
    return { refs };
  },
};
