/**
 * Which push subscriptions the server accepts (docs/plans/web-push-notifications.md §4).
 *
 * The server POSTs to a subscription's `endpoint`, a URL an anonymous caller
 * supplies: without a check that is a server-side request forgery vector
 * (internal hosts, cloud metadata, other ports). Only the push services the
 * browsers actually use are accepted:
 *
 * - `fcm.googleapis.com` — Chrome, Edge on Android, Opera, Samsung Internet,
 *   Brave (Firebase Cloud Messaging; `web-push` itself recognises
 *   `https://fcm.googleapis.com/fcm/send`).
 * - `jmt17.google.com` — the host current Chrome / Chromium hands out for
 *   the same service (`https://jmt17.google.com/fcm/send/…`; seen with
 *   Chromium 159 in the real-delivery spec, e2e/tests/push-real).
 * - `updates.push.services.mozilla.com` — Firefox (Mozilla autopush).
 * - `*.push.apple.com` — Safari on macOS and iOS (`web.push.apple.com`).
 * - `*.notify.windows.com` — Edge on Windows (WNS, e.g. `wns2-db5p.notify.windows.com`).
 *
 * Left out on purpose: `android.googleapis.com` (legacy GCM, shut down in
 * 2019; `web-push` still special-cases it but no current browser hands it
 * out) and Mozilla's staging autopush hosts (`*.stage.mozaws.net`, only a
 * Firefox Nightly pointed at staging uses them).
 *
 * `PUSH_EXTRA_ENDPOINT_HOSTS` (comma-separated exact host names) adds hosts,
 * e.g. for a self-hosted push service or a test run. It does not relax the
 * other rules: `https:`, the default port, no credentials. The API e2e
 * spec uses an unresolvable RFC 2606 host (`push.e2e.invalid`), so the
 * confirmation push fails at DNS lookup without touching the network or a
 * real push service; a delivering local stub would need TLS on port 443.
 *
 * Pure: no Prisma, no next-intl; safe to import in the browser (there the
 * env var is simply absent).
 */

/** Exact push-service hosts. */
export const PUSH_SERVICE_HOSTS: readonly string[] = [
  "fcm.googleapis.com",
  "jmt17.google.com",
  "updates.push.services.mozilla.com",
];
/** Host suffixes: any host below these (at least one more label). */
export const PUSH_SERVICE_HOST_SUFFIXES: readonly string[] = [".push.apple.com", ".notify.windows.com"];

export const PUSH_EXTRA_HOSTS_ENV = "PUSH_EXTRA_ENDPOINT_HOSTS";
export const MAX_PUSH_ENDPOINT_LENGTH = 2048;

/** Bytes of a P-256 public key in uncompressed form (0x04 ‖ X ‖ Y). */
export const P256DH_BYTES = 65;
/** Bytes of the Web Push authentication secret. */
export const AUTH_SECRET_BYTES = 16;

export type PushEndpointProblem = "tooLong" | "invalidUrl" | "notHttps" | "credentials" | "port" | "host";

type PushEnv = Readonly<Record<string, string | undefined>>;

function defaultEnv(): PushEnv {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/** The extra hosts of `PUSH_EXTRA_ENDPOINT_HOSTS`, lower-cased. */
export function extraPushEndpointHosts(env: PushEnv = defaultEnv()): Set<string> {
  const raw = env[PUSH_EXTRA_HOSTS_ENV] ?? "";
  return new Set(
    raw
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter((host) => host.length > 0),
  );
}

function isKnownHost(host: string, extra: ReadonlySet<string>): boolean {
  if (PUSH_SERVICE_HOSTS.includes(host) || extra.has(host)) return true;
  return PUSH_SERVICE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

/** Why an endpoint is refused, or null when the server may POST to it. */
export function pushEndpointProblem(raw: string, env: PushEnv = defaultEnv()): PushEndpointProblem | null {
  if (raw.length > MAX_PUSH_ENDPOINT_LENGTH) return "tooLong";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "invalidUrl";
  }
  if (url.protocol !== "https:") return "notHttps";
  if (url.username !== "" || url.password !== "") return "credentials";
  // `URL` drops an explicit default port (":443"), so any port left is another one.
  if (url.port !== "") return "port";
  // WHATWG URL lower-cases the host and turns IP literals into their
  // canonical form; neither an IPv4 nor a bracketed IPv6 literal matches a
  // listed name, and a trailing dot ("fcm.googleapis.com.") does not either.
  if (!isKnownHost(url.hostname, extraPushEndpointHosts(env))) return "host";
  return null;
}

export function isAllowedPushEndpoint(raw: string, env: PushEnv = defaultEnv()): boolean {
  return pushEndpointProblem(raw, env) === null;
}

const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

/** Bytes of a base64url string (padding optional), or null when it is not base64url. */
export function base64UrlByteLength(value: string): number | null {
  if (!BASE64URL_RE.test(value)) return null;
  const data = value.replace(/=+$/, "");
  if (data.length % 4 === 1) return null;
  return Math.floor((data.length * 3) / 4);
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (base64UrlByteLength(value) === null) return null;
  const base64 = value.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** A P-256 public key in uncompressed form, base64url: 65 bytes starting with 0x04. */
export function isValidP256dh(value: string): boolean {
  if (base64UrlByteLength(value) !== P256DH_BYTES) return false;
  const bytes = decodeBase64Url(value);
  return bytes !== null && bytes[0] === 0x04;
}

/** The 16-byte authentication secret, base64url. */
export function isValidAuthSecret(value: string): boolean {
  return base64UrlByteLength(value) === AUTH_SECRET_BYTES;
}
