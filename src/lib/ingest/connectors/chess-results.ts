// chess-results.com connector — PER-URL import only, NO crawling.
//
// chess-results.com has no public API, its 40k+ tournaments are not enumerable,
// and its file downloads sit behind session cookies; bulk scraping is brittle
// and raises ToS/robots concerns. So this connector deliberately does NOT
// enumerate (canEnumerate = false) and never crawls: an operator provides a
// direct URL to a TRF16 file (e.g. a chess-results export or a mirror they are
// authorised to use), which we fetch + normalize through the standard TRF
// pipeline. This keeps the source supported without hammering their server.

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
} from "@/lib/ingest/types";

export const chessResultsConnector: TournamentConnector = {
  source: "CHESS_RESULTS",
  canEnumerate: false, // no listing API, no crawl — per-URL only

  async fetch(ref: SourceRef): Promise<RawTournament> {
    const url = ref.fetchUrl ?? ref.externalRef;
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
          result.messages.join("; ") || "chess-results TRF parse failed",
        );
      }
      throw new IngestNormalizeError(
        "UNSUPPORTED_STRUCTURE",
        result.message ?? "unsupported chess-results TRF structure",
        result.code,
      );
    }
    return { kind: "trf-input", input: result.input };
  },
};
