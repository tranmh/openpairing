/**
 * The data directory of the offline profile (docs/plans/offline-single-binary.md,
 * "Architecture"): everything the laptop keeps lives under one root,
 * `OPENPAIRING_DATA_DIR` (set by the launcher; default `./offline-data`):
 *
 *   <root>/db/           the PGlite database
 *   <root>/images/       tournament images (the storage layer's filesystem mode)
 *   <root>/backups/      local backups (Phase 5)
 *   <root>/logs/         launcher and server logs (the binary's launcher)
 *   <root>/tmp/          the server's temporary files under the launcher (TMPDIR / TEMP)
 *   <root>/auth-secret   the generated AUTH_SECRET (file mode 0600)
 *   <root>/admin.yml     the local owner's generated password
 *
 * Pure path arithmetic (only `node:path`), so the seams that need one path
 * (bootstrap-admin, storage) import it without loading anything else.
 * Every `offline…` function answers null outside the profile: the hosted
 * caller then keeps its own value.
 */
import path from "node:path";
import { isOfflineProfile, type ProfileEnv } from "./profile";

export const DATA_DIR_VAR = "OPENPAIRING_DATA_DIR";
export const DEFAULT_DATA_DIR = "offline-data";

export interface OfflineDataLayout {
  root: string;
  db: string;
  images: string;
  backups: string;
  logs: string;
  tmp: string;
  authSecret: string;
  adminYml: string;
}

/** The layout under `OPENPAIRING_DATA_DIR` (resolved against `cwd`). */
export function offlineDataLayout(env: ProfileEnv = process.env, cwd: string = process.cwd()): OfflineDataLayout {
  const raw = env[DATA_DIR_VAR]?.trim();
  // A path known only at run time: kept out of the build trace (Turbopack
  // otherwise traces every file named like `images` / `backups` and this
  // folder into the hosted standalone — finding 31).
  const root = path.resolve(/*turbopackIgnore: true*/ cwd, raw ? raw : DEFAULT_DATA_DIR);
  return {
    root,
    db: path.join(/*turbopackIgnore: true*/ root, "db"),
    images: path.join(/*turbopackIgnore: true*/ root, "images"),
    backups: path.join(/*turbopackIgnore: true*/ root, "backups"),
    logs: path.join(/*turbopackIgnore: true*/ root, "logs"),
    tmp: path.join(/*turbopackIgnore: true*/ root, "tmp"),
    authSecret: path.join(/*turbopackIgnore: true*/ root, "auth-secret"),
    adminYml: path.join(/*turbopackIgnore: true*/ root, "admin.yml"),
  };
}

/**
 * Where the local owner's `admin.yml` lives and which role the bootstrap
 * gives that account, or null outside the profile (the hosted bootstrap:
 * `./admin.yml`, SUPER_ADMIN). The local owner is an ADMIN: every
 * tournament, event and rating list, the non-admin users, but none of the
 * SUPER_ADMIN-only jobs (system panel, backup purge, admin promotion) —
 * docs/plans/role-separation.md.
 */
export function offlineAdminBootstrap(
  env: ProfileEnv = process.env,
): { ymlPath: string; role: "ADMIN" } | null {
  if (!isOfflineProfile(env)) return null;
  return { ymlPath: offlineDataLayout(env).adminYml, role: "ADMIN" };
}

/** The image directory of the storage layer's filesystem mode, or null outside the profile. */
export function offlineImageDir(env: ProfileEnv = process.env): string | null {
  return isOfflineProfile(env) ? offlineDataLayout(env).images : null;
}

/** The migrations folder (`OPENPAIRING_MIGRATIONS_DIR`, default `./prisma/migrations`). */
export function offlineMigrationsDir(env: ProfileEnv = process.env, cwd: string = process.cwd()): string {
  const raw = env.OPENPAIRING_MIGRATIONS_DIR?.trim();
  return raw ? path.resolve(/*turbopackIgnore: true*/ cwd, raw) : path.resolve(/*turbopackIgnore: true*/ cwd, "prisma", "migrations");
}
