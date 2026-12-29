/**
 * The environment of the server process (docs/plans/offline-single-binary.md,
 * Phase 2). An allowlist, not a blocklist: from the user's environment only
 * what the operating system and child processes need passes; everything else
 * — DATABASE_URL, SMTP_*, S3_*, VAPID_*, UMAMI_*, AUTH_SECRET, NODE_OPTIONS,
 * the e2e test aids, any variable a later hosted feature adds — never
 * reaches the server, whatever the user's shell has set. Then the launcher's
 * own values.
 */
import path from "node:path";
import type { Env } from "./home";

/**
 * Variables of the operating system passed through (compared without case:
 * Windows' environment is case-insensitive). Locale and time zone stay, so
 * dates and the default language follow the machine.
 */
export const PASSTHROUGH_VARS = [
  // both
  "PATH",
  "TZ",
  "LANG",
  "LANGUAGE",
  // POSIX
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "XDG_RUNTIME_DIR",
  // Windows
  "SYSTEMROOT",
  "WINDIR",
  "SYSTEMDRIVE",
  "COMSPEC",
  "PATHEXT",
  "USERPROFILE",
  "USERNAME",
  "USERDOMAIN",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "COMMONPROGRAMFILES",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
  // Extra trusted certificate authorities for the sync client's https (finding 76): a network that
  // inspects TLS with its own CA (a school, a club's firewall) — and the Windows sync e2e's
  // throwaway test CA. Only adds trust anchors; the rule "https except loopback" is unchanged.
  "NODE_EXTRA_CA_CERTS",
  // Phase 3c, the daily hello: off (`OPENPAIRING_HELLO=off`, also `--no-hello`) or another server
  // than the build's default (`OPENPAIRING_SERVER_URL`; the test runs point it at this machine).
  "OPENPAIRING_HELLO",
  "OPENPAIRING_SERVER_URL",
  // Phase 5 C: the free space below which no change is saved (src/lib/offline/disk-guard.ts; default 100 MB).
  "OPENPAIRING_MIN_FREE_MB",
] as const;

const PASSTHROUGH = new Set<string>(PASSTHROUGH_VARS);

/** `LC_*` locale variables pass too. */
function passes(name: string): boolean {
  const upper = name.toUpperCase();
  return PASSTHROUGH.has(upper) || upper.startsWith("LC_");
}

export interface ServerEnvInputs {
  parent: Env;
  platform: NodeJS.Platform;
  appDir: string;
  dataDir: string;
  tmpDir: string;
  port: number;
  /** The binary's version: the `/download` page shows it in the profile. */
  version?: string;
  /** `--no-hello`: the server gets `OPENPAIRING_HELLO=off` (Phase 3c). */
  noHello?: boolean;
  /** Listen for other devices on this network (Phase 4): every interface, `OPENPAIRING_LAN=1`. */
  lan?: boolean;
  /** LAN on and the stored port was busy: the port slips were printed for (finding 87c); the server's card warns. */
  lanPortMovedFrom?: number;
}

/** Where the per-platform engines and the Java runtime sit in the unpacked app. */
export function enginePaths(appDir: string, platform: NodeJS.Platform) {
  const p = platform === "win32" ? path.win32 : path.posix;
  const exe = platform === "win32" ? ".exe" : "";
  return {
    bbpPairings: p.join(appDir, "engines", `bbpPairings${exe}`),
    javafoJar: p.join(appDir, "engines", "javafo.jar"),
    java: p.join(appDir, "jre", "bin", `java${exe}`),
    migrations: p.join(appDir, "prisma", "migrations"),
    serverJs: p.join(appDir, "server.js"),
  };
}

export const LOOPBACK_HOST = "127.0.0.1";
/** Every IPv4 interface: "allow other devices on this network" (Phase 4). */
export const LAN_BIND_HOST = "0.0.0.0";

/** The server's environment. */
export function buildServerEnv(input: ServerEnvInputs): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.parent)) {
    if (value !== undefined && passes(name)) env[name] = value;
  }
  const engines = enginePaths(input.appDir, input.platform);
  const url = `http://${LOOPBACK_HOST}:${input.port}`;
  Object.assign(env, {
    NODE_ENV: "production",
    OPENPAIRING_PROFILE: "offline",
    // The start-up hands the sign-in link and a fatal start error over in the
    // data directory instead of printing them (src/lib/offline/handoff.ts).
    OPENPAIRING_LAUNCHER: "1",
    OPENPAIRING_DATA_DIR: input.dataDir,
    OPENPAIRING_MIGRATIONS_DIR: engines.migrations,
    PORT: String(input.port),
    // Loopback only unless the LAN is on: no firewall prompt, nobody on the network.
    HOSTNAME: input.lan ? LAN_BIND_HOST : LOOPBACK_HOST,
    BBP_PAIRINGS_PATH: engines.bbpPairings,
    JAVAFO_PATH: engines.javafoJar,
    JAVA_PATH: engines.java,
    // The offline start-up closes the database on a signal (src/lib/offline/shutdown.ts):
    // Next's own handler would exit before the close.
    NEXT_MANUAL_SIG_HANDLE: "true",
    NEXT_TELEMETRY_DISABLED: "1",
  });
  if (input.lan) {
    // Phase 4: links name the LAN address (src/lib/offline/base-url.ts) and
    // Auth.js takes its origin from the request's (guarded) Host, so a phone is
    // never redirected to 127.0.0.1 — no NEXTAUTH_URL / APP_URL.
    env.OPENPAIRING_LAN = "1";
    if (input.lanPortMovedFrom !== undefined) env.OPENPAIRING_LAN_PORT_MOVED_FROM = String(input.lanPortMovedFrom);
  } else {
    env.NEXTAUTH_URL = url;
    env.APP_URL = url;
  }
  if (input.version) env.OPENPAIRING_VERSION = input.version;
  if (input.noHello) env.OPENPAIRING_HELLO = "off";
  // Temporary files (the engines' TRF files carry the roster) in the binary's own directory.
  for (const name of input.platform === "win32" ? ["TEMP", "TMP"] : ["TMPDIR"]) env[name] = input.tmpDir;
  return env;
}
