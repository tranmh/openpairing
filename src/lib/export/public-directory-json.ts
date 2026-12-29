/**
 * Stable, versioned envelope for the public *directory* JSON exports (club
 * directory, player rating lookup). The tournament exports live in
 * `public-json.ts`; these directory feeds aren't tied to a tournament, so they
 * carry a `kind` + the active `filters` instead of a tournament identity.
 *
 * The download headers are shared with the tournament exports via
 * `jsonDownloadHeaders` — no need to reinvent the Content-Disposition shape.
 */

export const PUBLIC_DIRECTORY_JSON_FORMAT = "openpairing-directory-json";
export const PUBLIC_DIRECTORY_JSON_VERSION = 1;

export interface PublicDirectoryEnvelope<F, T> {
  format: typeof PUBLIC_DIRECTORY_JSON_FORMAT;
  version: number;
  generatedAt: string;
  /** Which directory this is, e.g. "clubs" or "players". */
  kind: string;
  /** The filters that produced this result set, echoed back verbatim. */
  filters: F;
  /** Number of rows in `data`. */
  count: number;
  /** True when the result set was clipped to a server cap (more rows exist). */
  capped: boolean;
  data: T;
}

export function wrapDirectoryExport<F, T extends readonly unknown[]>(
  kind: string,
  filters: F,
  data: T,
  opts: { capped: boolean; generatedAt: string },
): PublicDirectoryEnvelope<F, T> {
  return {
    format: PUBLIC_DIRECTORY_JSON_FORMAT,
    version: PUBLIC_DIRECTORY_JSON_VERSION,
    generatedAt: opts.generatedAt,
    kind,
    filters,
    count: data.length,
    capped: opts.capped,
    data,
  };
}
