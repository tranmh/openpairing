import type { IngestSourceId, TournamentConnector } from "@/lib/ingest/types";
import { trfUrlConnector } from "@/lib/ingest/connectors/trf-url";
import { lichessConnector } from "@/lib/ingest/connectors/lichess";
import { chessResultsConnector } from "@/lib/ingest/connectors/chess-results";

const CONNECTORS: Record<string, TournamentConnector> = {
  TRF_URL: trfUrlConnector,
  LICHESS: lichessConnector,
  CHESS_RESULTS: chessResultsConnector,
  // OPENPAIRING_JSON (hub-to-hub) is a scoped follow-up: the public JSON bundle
  // is a read-only shape, not the auth-gated backup format, so it needs a
  // dedicated bundle→backup converter + the backup-sink extraction.
};

/** Look up a connector by source id, or undefined when unimplemented. */
export function getConnector(source: IngestSourceId): TournamentConnector | undefined {
  return CONNECTORS[source];
}
