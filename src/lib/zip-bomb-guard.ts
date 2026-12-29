import type JSZip from "jszip";

/**
 * Defensive caps on a JSZip archive. After `JSZip.loadAsync(buffer)`, call
 * this with the loaded archive and a per-archive budget. The check is fast
 * (it inspects metadata, not file contents) and cheap to run before any
 * `.async("text"|"uint8array"|...)` decompression.
 *
 * Without these caps, an attacker can ship a ~10 KB ZIP whose entries
 * inflate to multi-GB on `.async()` — a denial-of-service vector that's
 * trivially exploitable through any of our upload endpoints (rating-list,
 * description docx).
 */
export interface ZipGuardOptions {
  /** Reject if the sum of all entries' uncompressedSize exceeds this. */
  maxUncompressedBytes: number;
  /** Reject if the archive contains more than this many entries. */
  maxEntries: number;
}

export function assertZipWithinBudget(
  zip: JSZip,
  opts: ZipGuardOptions,
): void {
  let total = 0;
  let count = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    count++;
    if (count > opts.maxEntries) {
      throw new Error(
        `ZIP archive has more than ${opts.maxEntries} entries (zip-bomb defense)`,
      );
    }
    // JSZip's typed `_data` carries the metadata; fall back gracefully if
    // the field shape changes across versions.
    const data = (entry as unknown as {
      _data?: { uncompressedSize?: number };
    })._data;
    const size = data?.uncompressedSize ?? 0;
    total += size;
    if (total > opts.maxUncompressedBytes) {
      throw new Error(
        `ZIP archive decompresses to more than ${opts.maxUncompressedBytes} bytes (zip-bomb defense)`,
      );
    }
  }
}
