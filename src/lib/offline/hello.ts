/**
 * The daily hello of the offline app (docs/plans/offline-single-binary.md,
 * Phase 3c): at start and at most once a day, when the server is reachable,
 * `POST <server>/api/offline/hello` with `{ installationId, appVersion, os,
 * locale }` — nothing else (no account, no tournament, no counts of local
 * data). The answer names the current release; the app shows "update
 * available" when it is newer than this one.
 *
 * - **On by default, can be switched off:** on the Offline & Sync page
 *   (stored in the local database), with the launcher's `--no-hello` or the
 *   environment variable `OPENPAIRING_HELLO=off`. Off = no request at all.
 * - **Never blocks or delays a start:** `startHello` schedules the first try
 *   on a timer and returns at once; a try has a hard time limit
 *   (`HELLO_TIMEOUT_MS`, body included), never retries in a loop, and its
 *   back-off (1 h, doubling, at most 24 h) is stored before the request goes
 *   out — a crash or a restart loop cannot make a storm.
 * - **The server:** the one the arbiter connected to; else
 *   `OPENPAIRING_SERVER_URL`; else the build's default
 *   (`DEFAULT_SERVER_URL`, openpairing.org). In a test run (Vitest,
 *   `NODE_ENV=test`, or `OPENPAIRING_TEST_RUN=1`) only a loopback server is
 *   ever contacted: the production default resolves to "no hello" there.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import { offlineAppVersion, offlineOs, installationId as readInstallationId } from "./installation";
import type { ProfileEnv } from "./profile";
import { DEFAULT_SERVER_URL, normalizeServerUrl } from "./sync-client";

export const HELLO_SETTING_KEY = "offline.hello";
/** The whole exchange (connect, answer, body) of one hello. */
export const HELLO_TIMEOUT_MS = 5_000;
/** A successful hello is repeated after this long. */
export const HELLO_INTERVAL_MS = 24 * 60 * 60_000;
/** The first wait after a failed hello; doubles per failure up to `HELLO_INTERVAL_MS`. */
export const HELLO_BACKOFF_MS = 60 * 60_000;
/** How often the running app checks whether a hello is due. */
export const HELLO_CHECK_MS = 60 * 60_000;
/** The first check after the start (the start-up is long over by then). */
export const HELLO_FIRST_DELAY_MS = 10_000;
/** The largest answer read. */
const HELLO_ANSWER_MAX_BYTES = 4 * 1024;

export interface HelloState {
  /** The arbiter's switch on the Offline & Sync page (default on). */
  enabled: boolean;
  /** The first-start notice was closed. */
  disclosureSeen: boolean;
  /** The language the app was last used in (sent with the hello). */
  locale: Locale | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  failures: number;
  /** No hello before this time (back-off or the daily interval). */
  nextAttemptAt: string | null;
  /** The server's latest release at the last successful hello, and its download page. */
  latestVersion: string | null;
  downloadUrl: string | null;
  /** The "update available" hint was dismissed for this version. */
  dismissedVersion: string | null;
}

export const HELLO_DEFAULTS: HelloState = {
  enabled: true,
  disclosureSeen: false,
  locale: null,
  lastAttemptAt: null,
  lastSuccessAt: null,
  failures: 0,
  nextAttemptAt: null,
  latestVersion: null,
  downloadUrl: null,
  dismissedVersion: null,
};

type Client = Pick<PrismaClient, "appSetting">;

export async function readHelloState(client: Client): Promise<HelloState> {
  const row = await client.appSetting.findUnique({ where: { key: HELLO_SETTING_KEY } });
  if (!row) return { ...HELLO_DEFAULTS };
  try {
    const parsed = JSON.parse(row.value) as Partial<HelloState>;
    return { ...HELLO_DEFAULTS, ...parsed };
  } catch {
    return { ...HELLO_DEFAULTS };
  }
}

export async function updateHelloState(client: Client, patch: Partial<HelloState>): Promise<HelloState> {
  const next = { ...(await readHelloState(client)), ...patch };
  const value = JSON.stringify(next);
  await client.appSetting.upsert({ where: { key: HELLO_SETTING_KEY }, create: { key: HELLO_SETTING_KEY, value }, update: { value } });
  return next;
}

/** Is the hello switched off for this process (`OPENPAIRING_HELLO=off|0|false|no`; the launcher's `--no-hello` sets it)? */
export function helloOffByEnv(env: ProfileEnv = process.env): boolean {
  return /^(off|0|false|no)$/i.test(env.OPENPAIRING_HELLO?.trim() ?? "");
}

/** A test run: only a loopback server may be contacted. */
export function isTestRun(env: ProfileEnv = process.env): boolean {
  return Boolean(env.VITEST) || env.NODE_ENV === "test" || env.OPENPAIRING_TEST_RUN === "1";
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/**
 * Where the hello goes: the connected server, else `OPENPAIRING_SERVER_URL`,
 * else the build's default. Null: switched off by the environment, no valid
 * URL, or a test run that would reach a server other than this machine.
 */
export function helloServer(env: ProfileEnv, connected: string | null): string | null {
  if (helloOffByEnv(env)) return null;
  const raw = connected ?? (env.OPENPAIRING_SERVER_URL?.trim() || DEFAULT_SERVER_URL);
  let url: string;
  try {
    url = normalizeServerUrl(raw);
  } catch {
    return null;
  }
  if (isTestRun(env) && !LOOPBACK_HOSTS.has(new URL(url).hostname)) return null;
  return url;
}

/** The numeric core of a version ("0.3.1-abc1234" → [0, 3, 1]); null without one. */
function versionCore(v: string): number[] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * Is `latest` (the server's release) newer than `current` (this app)? By
 * the numeric core first; with the same core, a different full version
 * string (a rebuild: "0.3.1-abc" → "0.3.1-def") counts as newer — the server
 * only ever names its current release, so a different one is the one to get.
 * A development build ("dev", no numeric core) never sees an update.
 */
export function isNewerVersion(latest: string | null, current: string): boolean {
  if (!latest) return false;
  const a = versionCore(latest);
  const b = versionCore(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return latest.trim() !== current.trim();
}

/** The locale sent: the app's last-used language, else the system language, else the default. */
export function helloLocale(state: HelloState, env: ProfileEnv = process.env): Locale {
  if (state.locale && (locales as readonly string[]).includes(state.locale)) return state.locale;
  const sys = (env.LC_ALL || env.LC_MESSAGES || env.LANG || "").slice(0, 2).toLowerCase();
  return (locales as readonly string[]).includes(sys) ? (sys as Locale) : defaultLocale;
}

export type HelloPost = (url: string, body: unknown, timeoutMs: number) => Promise<{ status: number; text: string }>;

export type HelloOutcome = "off" | "no-server" | "not-due" | "sent" | "failed";

export interface HelloDeps {
  client: Client;
  env?: ProfileEnv;
  now?: () => Date;
  /** The request (default `postHello`); a test seam. */
  post?: HelloPost;
  /** The connected server's URL (null: not connected). */
  connectedUrl: () => Promise<string | null>;
  timeoutMs?: number;
  installationId?: () => string;
}

const answerShape = (v: unknown): { latestVersion: string | null; downloadUrl: string | null } => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === "string" && x.length <= max ? x : null);
  return { latestVersion: str(o.latestVersion, 64), downloadUrl: str(o.downloadUrl, 200) };
};

/** The answer's download page against the server, only as an http(s) link (never `javascript:` and the like). */
export function safeDownloadUrl(value: string | null, server: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, `${server}/`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * One exchange with a hard limit over the whole of it (connect, answer, body),
 * on `node:http(s)` with a connection of its own (`agent: false`): `fetch`
 * (undici) opens a second, empty connection after an abort to refill its pool
 * — measured against a black-holed server — and a hello must make exactly one.
 * Resolves to the answer, or throws. `NODE_EXTRA_CA_CERTS` applies (https).
 */
export async function postHello(url: string, body: unknown, timeoutMs: number): Promise<{ status: number; text: string }> {
  const target = new URL(`${url}/api/offline/hello`);
  const { request } = target.protocol === "https:" ? await import("node:https") : await import("node:http");
  const payload = Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err: Error | null, value?: { status: number; text: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) {
        req.destroy();
        reject(err);
      } else resolve(value!);
    };
    const req = request(
      target,
      { method: "POST", agent: false, headers: { "content-type": "application/json", accept: "application/json", "content-length": payload.length } },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > HELLO_ANSWER_MAX_BYTES) finish(new Error("answer too large"));
          else chunks.push(c);
        });
        res.on("end", () => finish(null, { status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", (e) => finish(e));
        res.on("aborted", () => finish(new Error("aborted")));
      },
    );
    const timer = setTimeout(() => finish(new Error("hello timed out")), timeoutMs);
    req.on("error", (e) => finish(e));
    req.end(payload);
  });
}

async function exchange(url: string, body: unknown, post: HelloPost, timeoutMs: number): Promise<{ status: number; json: unknown }> {
  const { status, text } = await post(url, body, timeoutMs);
  if (status === 204) return { status, json: null };
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status, json };
}

/**
 * Say hello if it is due. Never throws. With the hello off (switch or
 * environment) nothing is read from the network and nothing is sent.
 */
export async function helloIfDue(deps: HelloDeps): Promise<HelloOutcome> {
  const env = deps.env ?? process.env;
  const now = (deps.now ?? (() => new Date()))();
  try {
    if (helloOffByEnv(env)) return "off";
    const state = await readHelloState(deps.client);
    if (!state.enabled) return "off";
    if (state.nextAttemptAt && Date.parse(state.nextAttemptAt) > now.getTime()) return "not-due";
    const os = offlineOs();
    // A build for another system than the two the server knows (a developer's machine) says nothing.
    if (os === "other") return "no-server";
    const server = helloServer(env, await deps.connectedUrl());
    if (!server) return "no-server";
    // The back-off goes in first: whatever happens to this try, the next one waits.
    const failures = state.failures + 1;
    const backoff = Math.min(HELLO_BACKOFF_MS * 2 ** (failures - 1), HELLO_INTERVAL_MS);
    await updateHelloState(deps.client, { lastAttemptAt: now.toISOString(), failures, nextAttemptAt: new Date(now.getTime() + backoff).toISOString() });
    const body = {
      installationId: (deps.installationId ?? (() => readInstallationId(env)))(),
      appVersion: offlineAppVersion(env),
      os,
      locale: helloLocale(state, env),
    };
    try {
      const answer = await exchange(server, body, deps.post ?? postHello, deps.timeoutMs ?? HELLO_TIMEOUT_MS);
      if (answer.status !== 200 && answer.status !== 204) return "failed";
      const release = answer.status === 200 ? answerShape(answer.json) : { latestVersion: state.latestVersion, downloadUrl: state.downloadUrl };
      await updateHelloState(deps.client, {
        lastSuccessAt: now.toISOString(),
        failures: 0,
        nextAttemptAt: new Date(now.getTime() + HELLO_INTERVAL_MS).toISOString(),
        latestVersion: release.latestVersion,
        downloadUrl: safeDownloadUrl(release.downloadUrl, server),
      });
      return "sent";
    } catch {
      return "failed";
    }
  } catch (err) {
    console.warn("[offline] hello skipped:", (err as Error)?.message ?? err);
    return "failed";
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let interval: ReturnType<typeof setInterval> | null = null;

/**
 * Schedule the hello: a first check `HELLO_FIRST_DELAY_MS` after the start,
 * then every `HELLO_CHECK_MS`. Returns at once; the timers do not keep the
 * process alive. Nothing is scheduled with the hello off by the environment.
 */
export function startHello(deps: () => Promise<HelloDeps>, env: ProfileEnv = process.env): void {
  if (timer || interval || helloOffByEnv(env)) return;
  const tick = () => {
    void deps()
      .then((d) => helloIfDue(d))
      .catch(() => undefined);
  };
  timer = setTimeout(tick, HELLO_FIRST_DELAY_MS);
  timer.unref?.();
  interval = setInterval(tick, HELLO_CHECK_MS);
  interval.unref?.();
}

export function stopHello(): void {
  if (timer) clearTimeout(timer);
  if (interval) clearInterval(interval);
  timer = null;
  interval = null;
}

/** What the page shows: the switch, the notice, and the update hint. */
export interface HelloView {
  enabled: boolean;
  /** Switched off for this process by `--no-hello` / `OPENPAIRING_HELLO=off`. */
  offByLauncher: boolean;
  disclosureSeen: boolean;
  lastSuccessAt: string | null;
  appVersion: string;
  /** A newer release, not dismissed: its version and download page. */
  update: { version: string; downloadUrl: string | null } | null;
}

export function helloView(state: HelloState, env: ProfileEnv = process.env): HelloView {
  const appVersion = offlineAppVersion(env);
  const newer = isNewerVersion(state.latestVersion, appVersion) && state.dismissedVersion !== state.latestVersion;
  return {
    enabled: state.enabled,
    offByLauncher: helloOffByEnv(env),
    disclosureSeen: state.disclosureSeen,
    lastSuccessAt: state.lastSuccessAt,
    appVersion,
    update: newer && state.latestVersion ? { version: state.latestVersion, downloadUrl: state.downloadUrl } : null,
  };
}
