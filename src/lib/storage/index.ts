import type { StorageProvider } from "./types";
import { FilesystemStorageProvider } from "./fs-provider";
import { S3StorageProvider } from "./s3-provider";
import { offlineImageDir } from "@/lib/offline/paths";

export type { StorageProvider, StorageObject } from "./types";

/**
 * Resolve which storage driver to use from the environment.
 *
 * STORAGE_DRIVER:
 *   - "s3"          → force S3/MinIO (throws if S3_* config is incomplete)
 *   - "filesystem"  → force filesystem under STORAGE_DIR
 *   - "auto"/unset  → S3 when S3_BUCKET is present, else filesystem fallback
 */
function s3ConfigComplete(): boolean {
  return Boolean(
    process.env.S3_BUCKET &&
      process.env.S3_ACCESS_KEY &&
      process.env.S3_SECRET_KEY,
  );
}

export function createStorageProvider(): StorageProvider {
  // Offline profile: never S3, the filesystem mode in the data directory.
  const offlineDir = offlineImageDir();
  if (offlineDir) return new FilesystemStorageProvider(offlineDir);

  const driver = (process.env.STORAGE_DRIVER ?? "auto").toLowerCase();
  const wantS3 = driver === "s3" || (driver === "auto" && s3ConfigComplete());

  if (wantS3) {
    if (!s3ConfigComplete()) {
      throw new Error(
        "STORAGE_DRIVER=s3 but S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY are not all set",
      );
    }
    return new S3StorageProvider({
      endpoint: process.env.S3_ENDPOINT || undefined,
      region: process.env.S3_REGION || "us-east-1",
      accessKeyId: process.env.S3_ACCESS_KEY!,
      secretAccessKey: process.env.S3_SECRET_KEY!,
      bucket: process.env.S3_BUCKET!,
    });
  }

  return new FilesystemStorageProvider(process.env.STORAGE_DIR || "./storage");
}

// Singleton, reused across requests (pattern mirrors src/lib/db.ts).
const globalForStorage = globalThis as unknown as {
  storageProvider: StorageProvider | undefined;
};

export function getStorage(): StorageProvider {
  return (globalForStorage.storageProvider ??= createStorageProvider());
}

// --- Key scheme ----------------------------------------------------------

export function tournamentImagePrefix(tournamentId: string): string {
  return `tournaments/${tournamentId}/`;
}

export function imageObjectKeys(tournamentId: string, imageId: string): {
  full: string;
  thumb: string;
} {
  const base = `tournaments/${tournamentId}/${imageId}`;
  return { full: `${base}/full.webp`, thumb: `${base}/thumb.webp` };
}
