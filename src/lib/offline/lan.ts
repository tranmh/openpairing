/**
 * The LAN state of the running offline server (docs/plans/offline-single-
 * binary.md, Phase 4 A).
 *
 * Whether the server listens for other devices is decided by the launcher
 * at start (`OPENPAIRING_LAN=1`, `HOSTNAME=0.0.0.0`); the stored switch
 * (`lan-settings.ts`) may differ until the next start — the page says so.
 * Offline profile only; lazy-imported by the proxy and the routes.
 */
import os from "node:os";
import { currentLanAddresses, lanUrl, ownHostnames, preferredLanAddress, type LanAddress, type NetworkInterfaceInfoLike } from "./lan-addresses";
import { readLanSettingsCached, type LanSettings } from "./lan-settings";
import { offlineDataLayout } from "./paths";
import { isOfflineProfile, type ProfileEnv } from "./profile";
import type { LanFacts } from "./request-guard";

export const LAN_ENV_VAR = "OPENPAIRING_LAN";

/** This server process listens on every interface (set by the launcher). */
export function lanOn(env: ProfileEnv = process.env): boolean {
  return isOfflineProfile(env) && env[LAN_ENV_VAR] === "1";
}

export function serverPort(env: ProfileEnv = process.env): string | null {
  return env.PORT?.trim() || null;
}

let hostCache: { at: number; names: string[] } | null = null;
const HOST_CACHE_MS = 5_000;

/** The request guard's LAN facts (own names re-read every 5 s: a laptop may change networks during an event). */
export function lanFacts(env: ProfileEnv = process.env, now: number = Date.now()): LanFacts {
  const on = lanOn(env);
  if (!on) return { on: false, port: serverPort(env), ownHostnames: [] };
  if (!hostCache || now - hostCache.at >= HOST_CACHE_MS) {
    hostCache = { at: now, names: ownHostnames(os.networkInterfaces() as Record<string, NetworkInterfaceInfoLike[] | undefined>, os.hostname()) };
  }
  return { on: true, port: serverPort(env), ownHostnames: hostCache.names };
}

export function lanSettingsNow(env: ProfileEnv = process.env): LanSettings {
  return readLanSettingsCached(offlineDataLayout(env).root);
}

/**
 * The base URL other devices reach this server at, or null (LAN off, or no
 * network): the stored preferred address when it is still one of ours, else
 * the best ranked private address.
 */
export function lanBaseUrl(env: ProfileEnv = process.env): string | null {
  if (!lanOn(env)) return null;
  const port = serverPort(env);
  const address = preferredLanAddress(currentLanAddresses(), lanSettingsNow(env).preferredAddress);
  return address && port ? lanUrl(address, port) : null;
}

/** The loopback URL of this server (the owner's sign-in link: never the LAN address). */
export function loopbackBaseUrl(env: ProfileEnv = process.env): string {
  return `http://127.0.0.1:${serverPort(env) ?? "3000"}`;
}

export interface LanStatus {
  /** Listening for other devices now. */
  running: boolean;
  settings: LanSettings;
  /** The stored switch differs from what runs: a restart applies it. */
  restartNeeded: boolean;
  port: string | null;
  addresses: LanAddress[];
  /** What slips and links name (null: LAN off or no network). */
  baseUrl: string | null;
  /** The port slips were printed for when this start had to take another one (finding 87c), else null. */
  portMovedFrom: string | null;
}

export const LAN_PORT_MOVED_ENV_VAR = "OPENPAIRING_LAN_PORT_MOVED_FROM";

export function lanStatus(env: ProfileEnv = process.env): LanStatus {
  const running = lanOn(env);
  const settings = lanSettingsNow(env);
  const addresses = currentLanAddresses();
  return {
    running,
    settings,
    restartNeeded: settings.allowOtherDevices !== running,
    port: serverPort(env),
    addresses,
    baseUrl: running ? lanBaseUrl(env) : null,
    portMovedFrom: running ? env[LAN_PORT_MOVED_ENV_VAR]?.trim() || null : null,
  };
}
