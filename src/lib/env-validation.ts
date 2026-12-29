import { pushConfigWarning } from "@/lib/push/config";
import { offlineRequiredEnvVars } from "@/lib/offline/profile";

const REQUIRED_VARS =["DATABASE_URL", "AUTH_SECRET"] as const;

/**
 * Validate that required environment variables are set.
 * Returns an array of missing variable names (empty = all good).
 *
 * Also emits non-fatal startup warnings for risky optional settings
 * (see internalApiBaseUrlWarning, pushConfigWarning).
 */
export function validateEnv(): string[] {
  const missing: string[] = [];

  // The offline profile needs no DATABASE_URL (PGlite in its data directory).
  for (const name of offlineRequiredEnvVars() ?? REQUIRED_VARS) {
    if (!process.env[name]) {
      missing.push(name);
      console.error(`[Startup] ERROR: Required environment variable ${name} is not set`);
    }
  }

  const internalWarning = internalApiBaseUrlWarning(process.env.INTERNAL_API_BASE_URL);
  if (internalWarning) console.warn(`[Startup] WARNING: ${internalWarning}`);

  const pushWarning = pushConfigWarning(process.env);
  if (pushWarning) console.warn(`[Startup] WARNING: ${pushWarning}`);

  return missing;
}

function ipv4Octets(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const octets = m.slice(1).map(Number);
  return octets.every((o) => o <= 255) ? octets : null;
}

/**
 * True for loopback (localhost, 127.0.0.0/8, ::1) and private-network
 * addresses (RFC 1918 10/8, 172.16/12, 192.168/16; IPv6 ULA fc00::/7).
 * Literal check only — no DNS resolution.
 */
export function isLoopbackOrPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1") return true;
  const v4 = ipv4Octets(host.startsWith("::ffff:") ? host.slice("::ffff:".length) : host);
  if (v4) {
    const [a, b] = v4;
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return /^f[cd][0-9a-f]{0,2}:/.test(host);
}

/**
 * INTERNAL_API_BASE_URL is where the MCP loopback client sends REST calls —
 * WITH the caller's plaintext API token in the Authorization header. Pointing
 * it at a public host would ship every token off-box, so warn (not fail: a
 * multi-instance deploy may legitimately use an internal DNS name) unless the
 * host is loopback or a private address. Returns null when unset or safe.
 */
export function internalApiBaseUrlWarning(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  let hostname: string;
  try {
    hostname = new URL(raw).hostname;
  } catch {
    return `INTERNAL_API_BASE_URL (${raw}) is not a valid URL; MCP loopback calls will fail.`;
  }
  if (isLoopbackOrPrivateHost(hostname)) return null;
  return (
    `INTERNAL_API_BASE_URL points at ${hostname}, which is not loopback or a private address. ` +
    "The MCP server forwards each caller's plaintext API token to this host; " +
    "use 127.0.0.1/localhost or a private-network address unless that host is trusted."
  );
}
