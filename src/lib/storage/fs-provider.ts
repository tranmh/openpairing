import { promises as fs } from "node:fs";
import path from "node:path";
import type { StorageObject, StorageProvider } from "./types";

/**
 * Filesystem storage fallback. Writes objects under STORAGE_DIR (default
 * ./storage), mirroring BACKUP_DIR in src/lib/jobs/db-backup.ts. Keys are
 * sanitized so they can never escape the root via `..` traversal. A sidecar
 * `<file>.meta` records the content type (the only metadata we need).
 */
export class FilesystemStorageProvider implements StorageProvider {
  readonly driver = "filesystem" as const;
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolve(key: string): string {
    // Normalize and reject traversal: the resolved path must stay under root.
    const target = path.resolve(this.root, key);
    if (target !== this.root && !target.startsWith(this.root + path.sep)) {
      throw new Error(`Invalid storage key (path traversal): ${key}`);
    }
    return target;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
    await fs.writeFile(`${file}.meta`, contentType, "utf8");
  }

  async get(key: string): Promise<StorageObject | null> {
    const file = this.resolve(key);
    try {
      const body = await fs.readFile(file);
      let contentType = "application/octet-stream";
      try {
        contentType = (await fs.readFile(`${file}.meta`, "utf8")).trim() || contentType;
      } catch {
        // missing sidecar → default content type
      }
      return { body, contentType };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    const file = this.resolve(key);
    await fs.rm(file, { force: true });
    await fs.rm(`${file}.meta`, { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    const dir = this.resolve(prefix);
    await fs.rm(dir, { recursive: true, force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.access(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }
}
