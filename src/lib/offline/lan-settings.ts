/**
 * The LAN settings of one installation (docs/plans/offline-single-binary.md,
 * Phase 4 A), one small file `<data dir>/lan.json`, mode 0600:
 *
 * - `allowOtherDevices` — listen on every interface. The launcher reads it at
 *   start (it binds the socket; a running server cannot rebind), so a change
 *   applies at the next start; `--lan` / `--no-lan` override it for one start.
 * - `port` — the port the launcher used with the LAN on, so printed slips stay
 *   valid across restarts (default 3000; a busy port falls back to the next
 *   free one with a warning and that one is stored).
 * - `arbiterSignIn` — other devices may sign in with an arbiter account
 *   (default off; live: the proxy reads it on every request, cached 2 s).
 * - `preferredAddress` — the address to print when this machine has several.
 *
 * A file, not an `AppSetting` row: the launcher reads it before the server
 * (and the database) exist, and the proxy reads it on every request without
 * a query. Shared by the launcher (bundled) and the server: only `node:fs` /
 * `node:path`.
 */
import fs from "node:fs";
import path from "node:path";

export const LAN_SETTINGS_FILE = "lan.json";
export const LAN_DEFAULT_PORT = 3000;

export interface LanSettings {
  allowOtherDevices: boolean;
  port: number | null;
  arbiterSignIn: boolean;
  preferredAddress: string | null;
}

export const DEFAULT_LAN_SETTINGS: LanSettings = { allowOtherDevices: false, port: null, arbiterSignIn: false, preferredAddress: null };

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** A stored file's content (anything malformed → the defaults, field by field). */
export function parseLanSettings(raw: unknown): LanSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const port = typeof o.port === "number" && Number.isInteger(o.port) && o.port >= 1024 && o.port <= 65535 ? o.port : null;
  return {
    allowOtherDevices: o.allowOtherDevices === true,
    port,
    arbiterSignIn: o.arbiterSignIn === true,
    preferredAddress: typeof o.preferredAddress === "string" && IPV4_RE.test(o.preferredAddress) ? o.preferredAddress : null,
  };
}

export function lanSettingsFile(dataDir: string): string {
  return path.join(/*turbopackIgnore: true*/ dataDir, LAN_SETTINGS_FILE);
}

export function readLanSettings(dataDir: string): LanSettings {
  try {
    return parseLanSettings(JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ lanSettingsFile(dataDir), "utf8")));
  } catch {
    return { ...DEFAULT_LAN_SETTINGS };
  }
}

/** Writes the merged settings atomically (temp file + rename), mode 0600; returns them. */
export function writeLanSettings(dataDir: string, patch: Partial<LanSettings>): LanSettings {
  const next = parseLanSettings({ ...readLanSettings(dataDir), ...patch });
  const file = lanSettingsFile(dataDir);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(/*turbopackIgnore: true*/ tmp, file);
  cacheBox().value = null;
  return next;
}

type CacheEntry = { dataDir: string; at: number; value: LanSettings };
const CACHE_MS = 2_000;
const CACHE_KEY = Symbol.for("openpairing.offline.lanSettingsCache");

/**
 * One cache per process, on `globalThis`: the proxy and the route handlers are
 * separate bundles with their own module instances, and a write (the owner's
 * switch) must reach the proxy's reads at once, not after the cache ages out.
 */
function cacheBox(): { value: CacheEntry | null } {
  const g = globalThis as unknown as Record<symbol, { value: CacheEntry | null } | undefined>;
  return (g[CACHE_KEY] ??= { value: null });
}

/** `readLanSettings` cached for 2 s (the proxy reads it on every request); a write clears it. */
export function readLanSettingsCached(dataDir: string, now: number = Date.now()): LanSettings {
  const box = cacheBox();
  const cache = box.value;
  if (cache && cache.dataDir === dataDir && now - cache.at < CACHE_MS) return cache.value;
  const value = readLanSettings(dataDir);
  box.value = { dataDir, at: now, value };
  return value;
}
