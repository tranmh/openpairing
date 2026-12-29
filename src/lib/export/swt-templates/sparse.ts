/** A byte array stored as its non-zero runs: `[offset, hex]` pairs over `size` zero bytes. */
export interface SparseBytes {
  size: number;
  runs: readonly (readonly [number, string])[];
}

/** The bytes of a sparse template (a fresh copy every call). */
export function expandSparse(t: SparseBytes): Uint8Array {
  const out = new Uint8Array(t.size);
  for (const [at, hex] of t.runs) {
    for (let i = 0; i < hex.length; i += 2) out[at + i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return out;
}
