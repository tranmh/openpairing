// TRF-URL connector: fetch a FIDE TRF16 file from a public URL and normalize it
// through the existing TRF pipeline. Covers Swiss-Manager / SwissChess / JaVaFo
// / bbpPairings / Lichess exports — anything that publishes a TRF at a URL.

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

export const trfUrlConnector: TournamentConnector = {
  source: "TRF_URL",
  canEnumerate: false,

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
          result.messages.join("; ") || "TRF parse failed",
        );
      }
      throw new IngestNormalizeError(
        "UNSUPPORTED_STRUCTURE",
        result.message ?? "unsupported TRF structure",
        result.code,
      );
    }
    return { kind: "trf-input", input: result.input };
  },
};
