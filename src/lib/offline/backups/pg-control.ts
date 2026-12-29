/**
 * A cheap integrity check of a PostgreSQL data directory copy
 * (docs/plans/offline-single-binary.md, Phase 5 A): `global/pg_control` is
 * the cluster's control file — PostgreSQL refuses to start when its CRC-32C
 * does not match, so a backup whose control file checks out passed the first
 * thing PGlite reads on open. Its `state` says whether the copy was taken
 * after a clean shut-down (1) or of a cluster that was killed (6 "in
 * production": PGlite runs crash recovery on open — what a power cut leaves).
 *
 * The CRC covers the bytes before it; its offset depends on the PostgreSQL
 * version (296 bytes in 17), so it is found, not assumed: the first 4-byte
 * aligned offset in the plausible range whose stored value is the CRC of the
 * bytes before it. Pure (bytes in, facts out); no PGlite.
 */

const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0x82f63b78 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32C (Castagnoli), as PostgreSQL's `COMP_CRC32C`. */
export function crc32c(bytes: Uint8Array, end = bytes.length): number {
  let crc = 0xffffffff;
  for (let i = 0; i < end; i += 1) crc = TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** `DBState` of PostgreSQL 16 / 17 (`catalog/pg_control.h`). */
export const DB_STATES = ["startup", "shut down", "shut down in recovery", "shutting down", "in crash recovery", "in archive recovery", "in production"] as const;
export type DbState = (typeof DB_STATES)[number] | "unknown";

export interface ControlFacts {
  /** The CRC checks out. */
  ok: boolean;
  state: DbState;
  /** A clean shut-down: opens without recovery. */
  clean: boolean;
  controlVersion: number;
}

const STATE_OFFSET = 16; // system_identifier (8), pg_control_version (4), catalog_version_no (4)

export function readControlFacts(bytes: Uint8Array): ControlFacts {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 512) return { ok: false, state: "unknown", clean: false, controlVersion: 0 };
  const controlVersion = view.getUint32(8, true);
  let ok = false;
  for (let offset = 128; offset + 4 <= 512; offset += 4) {
    if (view.getUint32(offset, true) === crc32c(bytes, offset)) {
      ok = true;
      break;
    }
  }
  const raw = view.getUint32(STATE_OFFSET, true);
  const state: DbState = raw < DB_STATES.length ? DB_STATES[raw] : "unknown";
  return { ok, state, clean: state === "shut down", controlVersion };
}
