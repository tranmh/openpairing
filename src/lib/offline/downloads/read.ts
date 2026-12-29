/**
 * Reads the public manifest of the offline binaries for the `/download` page
 * (docs/plans/offline-single-binary.md, Phase 2b).
 *
 * Where it is: `OFFLINE_DOWNLOADS_DIR` — on the server the current release
 * directory, the same files Caddy serves under /downloads/ (docker-compose
 * mounts `./downloads` read-only into both containers;
 * `/srv/downloads/current` in the app). Unset (development, a fresh
 * install), missing, unreadable, too large or not a manifest → "unavailable"
 * with the reason; this module never throws, so the page never answers 500.
 *
 * Why a file and not an HTTP fetch from Caddy: no network hop, no second
 * Caddy listener, no start-order dependency between the two containers, and
 * the page reads exactly the bytes Caddy serves.
 *
 * The path is known only at run time, so its read carries
 * `turbopackIgnore` — without it Turbopack traces the whole project into the
 * hosted build (finding 31; `scripts/check-standalone.mjs` is the guard).
 *
 * A manifest read is cached for `CACHE_MS` per directory: the page is public
 * and the manifest changes once per deploy. "Unavailable" is not cached (a
 * missing file costs one failed open), so the first release shows up on the
 * next request after the deploy switched it in.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseDownloadManifest, type DownloadManifest } from "./manifest";

export const DOWNLOADS_DIR_VAR = "OFFLINE_DOWNLOADS_DIR";
export const MANIFEST_FILE = "manifest.json";
/** A manifest is a few hundred bytes; anything far larger is not one. */
export const MAX_MANIFEST_BYTES = 64 * 1024;
export const CACHE_MS = 30_000;

export type ManifestRead =
  | { state: "available"; manifest: DownloadManifest }
  | { state: "unavailable"; reason: "not-configured" | "missing" | "malformed" };

type Env = Readonly<Record<string, string | undefined>>;

interface Deps {
  env?: Env;
  now?: () => number;
  read?: (file: string) => Promise<Buffer>;
}

const cache = new Map<string, { at: number; value: ManifestRead }>();

/** Test seam: forget the cached reads. */
export function clearManifestCache(): void {
  cache.clear();
}

async function defaultRead(file: string): Promise<Buffer> {
  return readFile(/*turbopackIgnore: true*/ file);
}

export async function readDownloadManifest(deps: Deps = {}): Promise<ManifestRead> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const dir = env[DOWNLOADS_DIR_VAR]?.trim();
  if (!dir) return { state: "unavailable", reason: "not-configured" };
  const hit = cache.get(dir);
  if (hit && now() - hit.at < CACHE_MS) return hit.value;
  const value = await readUncached(path.join(/*turbopackIgnore: true*/ dir, MANIFEST_FILE), deps.read ?? defaultRead);
  if (value.state === "available") cache.set(dir, { at: now(), value });
  else cache.delete(dir);
  return value;
}

async function readUncached(file: string, read: (file: string) => Promise<Buffer>): Promise<ManifestRead> {
  let bytes: Buffer;
  try {
    bytes = await read(file);
  } catch {
    return { state: "unavailable", reason: "missing" };
  }
  if (bytes.length > MAX_MANIFEST_BYTES) return { state: "unavailable", reason: "malformed" };
  const manifest = parseDownloadManifest(bytes.toString("utf8"));
  return manifest ? { state: "available", manifest } : { state: "unavailable", reason: "malformed" };
}
