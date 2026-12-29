/**
 * Which app directories are in use (docs/plans/offline-single-binary.md,
 * Phase 2, finding 27). One home (`<home>/app-<version>/`) serves every data
 * directory, and two versions may run at once on two data directories; the
 * newer one must not remove the older one's app directory while it runs.
 *
 * - Every running launcher registers itself in `<home>/running/<id>.json`:
 *   its version and its liveness endpoints (`endpoint.ts`; the server's is
 *   known before it starts, so the entry is written once). Removed at a clean exit; a killed
 *   launcher's entry is found dead (no endpoint answers) and removed by the
 *   next clean-up.
 * - `<home>/maintenance.lock` (the single-instance lock of `lock.ts`, held
 *   by a launcher's endpoint) makes "register + make sure my version is
 *   unpacked" and "find the versions in use + remove the others" mutually
 *   exclusive. So a starting launcher either registered before the clean-up
 *   looked (and its version is kept), or after the clean-up finished (and it
 *   unpacks its version again if it was removed). Without the mutex a
 *   clean-up could look, a launcher register and find its directory still
 *   there, and the clean-up remove it under the starting server.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ProbeResult } from "./endpoint";
import { renameWithRetrySync } from "./lock";

export const RUNNING_DIR = "running";
export const MAINTENANCE_LOCK = "maintenance.lock";

export interface AppUser {
  nonce: string;
  version: string;
  pid: number;
  endpoint: string;
  serverEndpoint?: string;
}

export function runningDir(home: string): string {
  return path.join(home, RUNNING_DIR);
}

export function maintenanceLockFile(home: string): string {
  return path.join(home, MAINTENANCE_LOCK);
}

function entryFile(home: string, nonce: string): string {
  return path.join(runningDir(home), `${nonce}.json`);
}

/** Writes this launcher's entry (once, with both endpoints — finding 90), atomically; Windows' transient refusals retried. */
export function registerAppUser(home: string, user: AppUser): void {
  mkdirSync(runningDir(home), { recursive: true });
  const file = entryFile(home, user.nonce);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(user), { mode: 0o600 });
  renameWithRetrySync(tmp, file);
}

export function unregisterAppUser(home: string, nonce: string): void {
  rmSync(entryFile(home, nonce), { force: true });
}

/**
 * The versions some live launcher (or its server) runs; entries no endpoint
 * of which answers are removed. "unknown" counts as alive.
 */
export async function liveAppVersions(home: string, probe: (address: string, id: string) => Promise<ProbeResult>): Promise<Set<string>> {
  const versions = new Set<string>();
  let names: string[];
  try {
    names = readdirSync(runningDir(home));
  } catch {
    return versions;
  }
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const file = path.join(runningDir(home), name);
    let user: AppUser;
    try {
      user = JSON.parse(readFileSync(file, "utf8")) as AppUser;
    } catch {
      continue; // being written (renamed into place: never half) or unreadable: leave it
    }
    const endpoints = [user.endpoint, user.serverEndpoint].filter((e): e is string => typeof e === "string" && e.length > 0);
    const results = await Promise.all(endpoints.map((e) => probe(e, user.nonce)));
    if (endpoints.length > 0 && results.every((r) => r === "dead")) {
      rmSync(file, { force: true });
      continue;
    }
    versions.add(user.version);
  }
  return versions;
}

/** The version an `app-*` entry belongs to: `app-<v>`, `app-<v>.partial-…`, `app-<v>.stale-…`. */
export function appEntryVersion(name: string): string | null {
  const m = /^app-(.+?)(?:\.(?:partial|stale)-.*)?$/.exec(name);
  return m ? m[1] : null;
}
