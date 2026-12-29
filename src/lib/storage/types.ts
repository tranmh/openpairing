/**
 * Minimal blob-storage contract shared by the S3/MinIO and filesystem
 * providers. Keys are forward-slash paths (e.g.
 * `tournaments/<id>/<imageId>/full.webp`); providers map them onto object
 * keys or on-disk paths. This is the app's first persistent-blob layer — see
 * src/lib/storage/index.ts for selection + fallback.
 */
export interface StorageObject {
  body: Buffer;
  contentType: string;
}

export interface StorageProvider {
  /** The driver name, for diagnostics/logging. */
  readonly driver: "s3" | "filesystem";
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StorageObject | null>;
  delete(key: string): Promise<void>;
  /** Delete every object whose key starts with `prefix` (cleanup on delete). */
  deletePrefix(prefix: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
