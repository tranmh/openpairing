/**
 * This installation of the offline app (docs/plans/offline-single-binary.md,
 * Phase 3b, and Phase 3c "Installation number"): a random id made at the
 * first use, stored in the data directory — never derived from hardware,
 * the user name or the network. A new data directory is a new installation;
 * deleting the data forgets it. Phase 3c (statistics) only reads it.
 *
 * Also the other files the sync keeps beside the database: the key that
 * encrypts the stored openpairing.org token (./sync-connection.ts) and the
 * JSON snapshots a sync writes before it replaces a local tournament.
 *
 * File system only, no database. Every sync call carries `syncClientInfo()`
 * (installation id, app version, operating system, plus the backup format
 * and migration head the caller adds).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { offlineDataLayout } from "./paths";
import type { ProfileEnv } from "./profile";

/** The sync files under the data directory (beside `offlineDataLayout`'s). */
export interface SyncFiles {
  installationId: string;
  syncKey: string;
  safetyDir: string;
}

export function syncFiles(env: ProfileEnv = process.env): SyncFiles {
  const root = offlineDataLayout(env).root;
  return {
    installationId: path.join(/*turbopackIgnore: true*/ root, "installation-id"),
    syncKey: path.join(/*turbopackIgnore: true*/ root, "sync-key"),
    safetyDir: path.join(/*turbopackIgnore: true*/ root, "sync-safety"),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Is this an installation id (a random UUID v4)? */
export function isInstallationId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * Create a small secret-ish file once: exclusive create with mode 0600, so
 * two starts at once never write two different values; afterwards the
 * stored value is read. `valid` rejects a damaged file (then it is an error
 * the caller reports, never silently replaced — a replaced key would make
 * the stored token unreadable without saying why).
 */
function createOnce(file: string, make: () => string, valid: (v: string) => boolean): string {
  mkdirSync(path.dirname(/*turbopackIgnore: true*/ file), { recursive: true });
  if (!existsSync(/*turbopackIgnore: true*/ file)) {
    try {
      writeFileSync(/*turbopackIgnore: true*/ file, `${make()}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
  const value = readFileSync(/*turbopackIgnore: true*/ file, "utf8").trim();
  if (!valid(value)) throw new Error(`[offline] ${file} is damaged; delete it to create a new one`);
  return value;
}

/** This installation's id (created at the first call). */
export function installationId(env: ProfileEnv = process.env): string {
  return createOnce(syncFiles(env).installationId, () => randomUUID(), isInstallationId);
}

/** The 32-byte key of the token encryption (created at the first call). */
export function syncKey(env: ProfileEnv = process.env): Buffer {
  const hex = createOnce(
    syncFiles(env).syncKey,
    () => randomBytes(32).toString("hex"),
    (v) => /^[0-9a-f]{64}$/.test(v),
  );
  return Buffer.from(hex, "hex");
}

export type OfflineOs = "linux-x64" | "win-x64" | "other";

/** The operating system as the download page names it. */
export function offlineOs(platform: string = process.platform, arch: string = process.arch): OfflineOs {
  if (arch !== "x64") return "other";
  if (platform === "linux") return "linux-x64";
  if (platform === "win32") return "win-x64";
  return "other";
}

/** The app version (the launcher's `OPENPAIRING_VERSION`; "dev" when run from a checkout). */
export function offlineAppVersion(env: ProfileEnv = process.env): string {
  return env.OPENPAIRING_VERSION?.trim() || "dev";
}

/** What every sync call says about this installation (Phase 3c counts it). */
export interface SyncClientInfo {
  installationId: string;
  appVersion: string;
  os: OfflineOs;
}

export function syncClientInfo(env: ProfileEnv = process.env): SyncClientInfo {
  return { installationId: installationId(env), appVersion: offlineAppVersion(env), os: offlineOs() };
}
