/**
 * Where the offline binary keeps its files (docs/plans/offline-single-binary.md,
 * Phase 2). Pure path arithmetic.
 *
 *   <home>/app-<version>/   the unpacked app of one version (removable, re-made from the binary)
 *   <home>/running/         which launcher runs which version (`app-users.ts`)
 *   <home>/maintenance.lock unpacking / removing app directories, one launcher at a time
 *   <home>/data/            the default data directory (OPENPAIRING_DATA_DIR):
 *     db/ images/ backups/  the database, images, backups, secrets (src/lib/offline/paths.ts)
 *     logs/                 launcher and server logs (rotated by size)
 *     tmp/                  the server's temporary files (pairing-engine TRF files)
 *     openpairing.lock      the single-instance lock
 *
 * <home>: `OPENPAIRING_HOME`, else `%LOCALAPPDATA%\OpenPairing` on Windows,
 * `${XDG_DATA_HOME:-~/.local/share}/openpairing` elsewhere. `--data-dir`
 * moves the data directory — and with it its logs, temporary files and lock:
 * everything that belongs to one running instance lives under the directory
 * its lock guards, so two instances on two data directories never share a
 * log or empty each other's temporary files (finding 27).
 */
import path from "node:path";

export type Env = Readonly<Record<string, string | undefined>>;

export interface HomeInputs {
  env: Env;
  platform: NodeJS.Platform;
  homedir: string;
}

/** The root of everything the binary writes. */
export function resolveHome({ env, platform, homedir }: HomeInputs): string {
  const p = platform === "win32" ? path.win32 : path.posix;
  const explicit = env.OPENPAIRING_HOME?.trim();
  if (explicit) return p.resolve(explicit);
  if (platform === "win32") {
    const local = env.LOCALAPPDATA?.trim() || p.join(homedir, "AppData", "Local");
    return p.join(local, "OpenPairing");
  }
  const xdg = env.XDG_DATA_HOME?.trim();
  // XDG: a relative XDG_DATA_HOME is invalid and is ignored.
  const base = xdg && p.isAbsolute(xdg) ? xdg : p.join(homedir, ".local", "share");
  return p.join(base, "openpairing");
}

export interface LauncherLayout {
  home: string;
  appDir: string;
  dataDir: string;
  logsDir: string;
  tmpDir: string;
  lockFile: string;
}

/** The directory name of one version's unpacked app. */
export function appDirName(version: string): string {
  return `app-${version}`;
}

export function launcherLayout(
  home: string,
  version: string,
  platform: NodeJS.Platform,
  dataDirOverride?: string,
): LauncherLayout {
  const p = platform === "win32" ? path.win32 : path.posix;
  const dataDir = dataDirOverride ? p.resolve(dataDirOverride) : p.join(home, "data");
  return {
    home,
    appDir: p.join(home, appDirName(version)),
    dataDir,
    logsDir: p.join(dataDir, "logs"),
    tmpDir: p.join(dataDir, "tmp"),
    lockFile: p.join(dataDir, "openpairing.lock"),
  };
}

/**
 * The `app-*` entries of `<home>` other than the current version's: older
 * versions and the leftovers of an interrupted unpack (`.partial-…`,
 * `.stale-…`). Removed after a successful start.
 */
export function obsoleteAppEntries(entries: readonly string[], version: string): string[] {
  const current = appDirName(version);
  return entries.filter((name) => name.startsWith("app-") && name !== current).sort();
}
