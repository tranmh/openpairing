import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";

/** The database or an open transaction. */
type Executor = PrismaClient | Prisma.TransactionClient;

/**
 * Instance-wide runtime settings, backed by the `AppSetting` table: switches a
 * SUPER_ADMIN flips without a redeploy (Admin → System, `GET/PUT
 * /api/admin/settings`).
 *
 * Every setting is declared in `APP_SETTINGS`; a key that is not there is
 * refused (`UnknownAppSettingError`). The database value wins; without one —
 * or when it does not parse, or the read fails — the environment variable the
 * setting replaces decides, exactly as before the setting existed.
 *
 * Cache policy: a value read from the database is kept per process for
 * `APP_SETTINGS_CACHE_TTL_MS` (30 s), so the admin-alerting path does not hit
 * the database on every 5xx, and a toggle reaches every process within 30 s
 * (at once in the process that wrote it: `writeSetting` drops its entry). A
 * failed read is not cached and never throws: the caller gets the environment
 * value and the next call reads again. `notifyAdmin` sits on the 5xx alerting
 * path, so a failing read only warns on the console (once per process) and
 * never alerts — no recursion.
 *
 * Test seam: with `APP_SETTINGS_DATABASE_READS=off` (vitest.config.ts sets
 * it) the settings are not read from the database at all — the environment
 * decides — so unit tests cannot be switched by a reachable database. Tests
 * of the settings opt in with `vi.stubEnv("APP_SETTINGS_DATABASE_READS", "on")`.
 * Production never sets it.
 */

interface AppSettingDef<T> {
  /** The stored string → value; undefined when it does not parse. */
  parse: (raw: string) => T | undefined;
  serialize: (value: T) => string;
  /** The environment variable the database value overrides. */
  envVar: string;
  /** The value without a (valid) database value: read from the environment at call time. */
  fallback: () => T;
}

function parseBoolean(raw: string): boolean | undefined {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return undefined;
}

export const APP_SETTINGS = {
  /**
   * Admin notifications: the 5xx / job-failure alerts (`notifyAdmin`), the
   * new-user mail (`notifyUserRegistered`) and the daily digest. Off silences
   * all three. Environment: `ADMIN_NOTIFICATION_ENABLED` (anything but
   * "false" = on).
   */
  "notify.adminEnabled": {
    parse: parseBoolean,
    serialize: (value: boolean) => String(value),
    envVar: "ADMIN_NOTIFICATION_ENABLED",
    fallback: () => process.env.ADMIN_NOTIFICATION_ENABLED !== "false",
  } satisfies AppSettingDef<boolean>,
  /**
   * The server half of the offline sync (docs/plans/offline-single-binary.md,
   * Phase 3): checkout / push / check-in / status of a tournament answer 404
   * while off. Environment: `OFFLINE_SYNC_ENABLED` (only "true" = on; default
   * off).
   */
  "offline.syncEnabled": {
    parse: parseBoolean,
    serialize: (value: boolean) => String(value),
    envVar: "OFFLINE_SYNC_ENABLED",
    fallback: () => process.env.OFFLINE_SYNC_ENABLED === "true",
  } satisfies AppSettingDef<boolean>,
  /**
   * The offline app's statistics on this server (docs/plans/offline-single-
   * binary.md, Phase 3c): the daily hello of an installation, its sync calls
   * and the /download counter are stored. Off: the hello answers 204 and
   * nothing is stored, the download redirect still redirects. Independent of
   * `offline.syncEnabled`. Environment: `OFFLINE_STATS_ENABLED` (only "false"
   * = off; default on).
   */
  "offline.statsEnabled": {
    parse: parseBoolean,
    serialize: (value: boolean) => String(value),
    envVar: "OFFLINE_STATS_ENABLED",
    fallback: () => process.env.OFFLINE_STATS_ENABLED !== "false",
  } satisfies AppSettingDef<boolean>,
} as const;

export type AppSettingKey = keyof typeof APP_SETTINGS;
export type AppSettingValue<K extends AppSettingKey> = ReturnType<
  (typeof APP_SETTINGS)[K]["fallback"]
>;
export const APP_SETTING_KEYS = Object.keys(APP_SETTINGS) as AppSettingKey[];

export class UnknownAppSettingError extends Error {
  constructor(key: string) {
    super(`Unknown app setting: ${key}`);
    this.name = "UnknownAppSettingError";
  }
}

/** How long a value read from the database is kept per process. */
export const APP_SETTINGS_CACHE_TTL_MS = 30_000;

const cache = new Map<string, { stored: string | null; at: number }>();
let warnedReadFailure = false;

/** Tests: forget every cached value. */
export function resetAppSettingsCache(): void {
  cache.clear();
  warnedReadFailure = false;
}

function definition<K extends AppSettingKey>(key: K): AppSettingDef<AppSettingValue<K>> {
  if (typeof key !== "string" || !Object.hasOwn(APP_SETTINGS, key)) {
    throw new UnknownAppSettingError(String(key));
  }
  return APP_SETTINGS[key] as unknown as AppSettingDef<AppSettingValue<K>>;
}

/**
 * The stored string (null: none), or undefined when the read failed. Cached
 * for the TTL when the read succeeded.
 */
async function readStored(key: string): Promise<string | null | undefined> {
  if (process.env.APP_SETTINGS_DATABASE_READS === "off") return undefined;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < APP_SETTINGS_CACHE_TTL_MS) return hit.stored;
  try {
    const stored = await getAppSetting(key);
    cache.set(key, { stored, at: Date.now() });
    return stored;
  } catch (error) {
    if (!warnedReadFailure) {
      warnedReadFailure = true;
      console.warn(
        `[AppSettings] reading "${key}" failed; using the environment value:`,
        error,
      );
    }
    return undefined;
  }
}

export interface AppSettingState<K extends AppSettingKey> {
  key: K;
  value: AppSettingValue<K>;
  /** "database": a stored value decides; "environment": the fallback does. */
  source: "database" | "environment";
  /** What the environment alone would give. */
  environmentValue: AppSettingValue<K>;
}

/**
 * The value in effect and where it comes from. Never throws on a read
 * failure. `fresh`: skip the cache (read the database now).
 */
export async function readSettingState<K extends AppSettingKey>(
  key: K,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<AppSettingState<K>> {
  const def = definition(key);
  const environmentValue = def.fallback();
  if (fresh) cache.delete(key);
  const stored = await readStored(key);
  const parsed = typeof stored === "string" ? def.parse(stored) : undefined;
  return parsed === undefined
    ? { key, value: environmentValue, source: "environment", environmentValue }
    : { key, value: parsed, source: "database", environmentValue };
}

/** The value in effect: the database's, else the environment's. */
export async function resolveSetting<K extends AppSettingKey>(
  key: K,
): Promise<AppSettingValue<K>> {
  return (await readSettingState(key)).value;
}

/**
 * The stored string of a setting (null: none), read from the database (or the
 * given transaction) — never the cache, never the environment. Throws on a
 * read failure: for writers that must know the stored value (the settings
 * PUT's before / after).
 */
export async function readStoredSetting(
  key: AppSettingKey,
  client: Executor = db,
): Promise<string | null> {
  definition(key);
  const row = await client.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

/** A value as it is stored. */
export function serializeSetting<K extends AppSettingKey>(
  key: K,
  value: AppSettingValue<K>,
): string {
  return definition(key).serialize(value);
}

/**
 * Store a value, or delete the row with `null` (the environment decides
 * again); effective at once in this process, within the TTL elsewhere. Pass a
 * transaction to write together with the audit entry; the caller drops the
 * cache again after the commit (`forgetSetting`).
 */
export async function writeSetting<K extends AppSettingKey>(
  key: K,
  value: AppSettingValue<K> | null,
  client: Executor = db,
): Promise<void> {
  const def = definition(key);
  if (value === null) {
    await client.appSetting.deleteMany({ where: { key } });
  } else {
    const raw = def.serialize(value);
    await client.appSetting.upsert({
      where: { key },
      create: { key, value: raw },
      update: { value: raw },
    });
  }
  cache.delete(key);
}

/** Drop a setting's cached value in this process. */
export function forgetSetting(key: AppSettingKey): void {
  cache.delete(key);
}

/**
 * Are admin notifications on (`notify.adminEnabled`)? Async; a failing
 * settings read falls back to `ADMIN_NOTIFICATION_ENABLED` and never throws.
 */
export async function isAdminNotifyEnabled(): Promise<boolean> {
  return resolveSetting("notify.adminEnabled");
}

/** Read a raw setting. Returns null when the key has never been written. */
export async function getAppSetting(key: string): Promise<string | null> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

/** Write (upsert) a raw setting. */
export async function setAppSetting(key: string, value: string): Promise<void> {
  await db.appSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}
