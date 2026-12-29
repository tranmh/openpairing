import { createHash } from "node:crypto";

/** sha256 hex digest of a UTF-8 string. Used as the ingest content-hash. */
export function sha256(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/** sha256 hex digest of raw bytes (a binary upload such as an `.SWT` file). */
export function sha256Bytes(input: Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}
