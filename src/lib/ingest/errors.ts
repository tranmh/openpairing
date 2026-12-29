// Normalization failure raised by a connector when fetched bytes can't be
// turned into a persistable tournament (parse error, unsupported structure like
// team/knockout TRF, empty payload). The sync engine catches this and records
// it on the feed / JobRun without crashing the whole tick.

export type IngestNormalizeCode =
  | "PARSE_FAILED"
  | "UNSUPPORTED_STRUCTURE"
  | "EMPTY";

export class IngestNormalizeError extends Error {
  constructor(
    public readonly code: IngestNormalizeCode,
    message: string,
    /** Structural sub-code, e.g. TEAM_TOURNAMENT / KNOCKOUT_TOURNAMENT. */
    public readonly detailCode?: string,
  ) {
    super(message);
    this.name = "IngestNormalizeError";
  }
}
