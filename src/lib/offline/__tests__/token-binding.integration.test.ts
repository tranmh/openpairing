/**
 * Finding 71 (b) and (c) (docs/plans/offline-single-binary.md): the binary's
 * personal API token for openpairing.org.
 *
 * (b) It is bound to the server URL it was verified against. The local
 *     routes take no server URL from the request except `connect`, which
 *     takes URL and token together and verifies them before storing; the
 *     stored token is sealed with its URL, so a stored URL changed by any
 *     other means makes it unreadable (no request leaves); a tournament
 *     linked to one server is never pushed / asked about at another.
 * (c) It never appears in a response body of the local routes, the /sync
 *     page's data, a log line (console, stdout, stderr), an error, the
 *     audit log of either side, the stored connection or a safety snapshot
 *     — over connect → list → take offline → push → failing pushes
 *     (released online, network down, token revoked).
 *
 * Two real databases in one process as in binary-sync.integration.test.ts:
 * the server's real route handlers on PostgreSQL behind a fetch adapter,
 * the laptop's REAL local routes (`/api/offline/local/*`) on PGlite.
 *
 * Runs only under `npm run test:integration` with DATABASE_URL set.
 */
import "dotenv/config";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  session: { user: { id: "", role: "ADMIN" } },
  headers: { current: new Headers() },
  ctx: null as unknown,
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => (hoisted.session.user.id ? { user: hoisted.session.user, expires: "2099-01-01" } : null)),
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn(), unstable_cache: (fn: unknown) => fn, updateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => hoisted.headers.current),
  cookies: vi.fn(async () => ({ get: () => undefined, getAll: () => [], has: () => false, set: () => {}, delete: () => {} })),
}));
vi.mock("@/lib/tournament-completed-hooks", () => ({ fireTournamentCompleted: vi.fn() }));
vi.mock("@/lib/app-settings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/app-settings")>()),
  resolveSetting: vi.fn(async (key: string) => key === "offline.syncEnabled"),
}));
// The real English texts (the shared setup's stand-in has no `t.has`): an error text with its parameters filled in is searched too.
vi.mock("next-intl/server", async () => {
  const messages = (await import("../../../../messages/en.json")).default as Record<string, unknown>;
  const lookup = (ns: string | undefined, key: string): unknown =>
    `${ns ? `${ns}.` : ""}${key}`.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), messages);
  const translator = (ns?: string) => {
    const t = (key: string, params: Record<string, unknown> = {}) => {
      const text = lookup(ns, key);
      return typeof text === "string" ? text.replace(/\{(\w+)[^}]*\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`)) : `${ns}.${key}`;
    };
    t.has = (key: string) => typeof lookup(ns, key) === "string";
    return t;
  };
  return {
    getTranslations: vi.fn(async (arg?: string | { namespace?: string }) => translator(typeof arg === "string" ? arg : arg?.namespace)),
    getLocale: vi.fn(async () => "en"),
    getMessages: vi.fn(async () => messages),
    getRequestConfig: vi.fn((fn: unknown) => fn),
  };
});
// The local routes' guard (its profile check included): the local owner of the laptop. Server and laptop share this process, so the
// offline profile is NOT switched on here — the server half answers 404 in it.
vi.mock("@/app/api/offline/local/_shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/app/api/offline/local/_shared")>()),
  requireLocalOwner: vi.fn(async () => {
    const ctx = hoisted.ctx as { ownerId: string };
    return { ctx, userId: ctx.ownerId };
  }),
}));

import { PrismaPGlite } from "pglite-prisma-adapter";
import type { PGlite } from "@electric-sql/pglite";
import { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { createApiTokenForUser } from "@/lib/api-token/manage";
import { wrapOfflineClient } from "../client";
import { releaseCheckoutTx } from "../checkout";
import { applyMigrations, readMigrationsDir } from "../migrate";
import { offlineMigrationsDir } from "../paths";
import { openPGlite, pgliteMigrationExecutor } from "../pglite";
import { SYNC_COLUMNS_OMIT } from "../sync-columns";
import { connectedClient, currentConnection, listLocalSync, pushTournament, type BinaryContext } from "../binary-sync";
import { CONNECTION_SETTING_KEY } from "../sync-connection";
import { resolveRoute, inProcessDriver } from "./helpers/in-process-api";
import { deleteTournamentAsTheRouteDoes } from "../demo-data/remove";
import * as connectionRoute from "@/app/api/offline/local/connection/route";
import * as remoteRoute from "@/app/api/offline/local/remote/route";
import * as syncRoute from "@/app/api/offline/local/sync/route";
import { TournamentBuilder } from "../../../../e2e/data/tournament-builder";
import { generatePlayers } from "../../../../e2e/data/player-builder";

const haveDb = Boolean(process.env.DATABASE_URL);
const RUN = `zz-p3b-tok-${Date.now()}`;
const SERVER_A = "http://localhost:3999";
const SERVER_B = "http://127.0.0.1:3998";
const driver = inProcessDriver();
type Rec = Record<string, unknown>;

let pg: PGlite;
let laptop: PrismaClient;
let dataDir = "";
let serverUserId = "";
let token = "";
let tokenId = "";
let ctx: BinaryContext;
const createdServer: string[] = [];

/** Everything that left a component as text: responses, logs, errors. Searched for the token at the end. */
const outputs: string[] = [];
/** Requests the client made: `METHOD origin path`. */
const fetchLog: string[] = [];
const network = { down: false };

async function serverFetch(input: URL | RequestInfo, init: RequestInit = {}): Promise<Response> {
  const u = new URL(String(input));
  const method = (init.method ?? "GET").toUpperCase();
  fetchLog.push(`${method} ${u.origin} ${u.pathname}`);
  if (network.down) throw new TypeError("fetch failed");
  const { file, params } = resolveRoute(u.pathname);
  const mod = (await import(/* @vite-ignore */ file)) as Record<string, ((req: Request, c: unknown) => Promise<Response>) | undefined>;
  const handler = mod[method];
  if (!handler) return new Response(null, { status: 405 });
  const h = new Headers(init.headers as HeadersInit);
  h.set("x-openpairing-method", method);
  h.set("x-openpairing-path", u.pathname);
  const { NextRequest } = await import("next/server");
  const req = new NextRequest(u, { method, headers: h, body: init.body as BodyInit | undefined, duplex: "half" } as never);
  const sessionUser = hoisted.session.user.id;
  hoisted.session.user.id = "";
  hoisted.headers.current = h;
  try {
    const res = await handler(req, { params: Promise.resolve(params) });
    outputs.push(`server answer ${method} ${u.pathname}: ${await res.clone().text()}`);
    return res;
  } finally {
    hoisted.headers.current = new Headers();
    hoisted.session.user.id = sessionUser;
  }
}

type Handler = (r: Request, c: { params: Promise<object> }) => Promise<Response>;

/** A local route of the laptop, its answer recorded. */
async function local(handler: unknown, method: string, p: string, body?: unknown): Promise<{ status: number; body: Rec }> {
  const res = await (handler as Handler)(
    new Request(`http://127.0.0.1:43123${p}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    }),
    { params: Promise.resolve({}) },
  );
  const text = await res.text();
  outputs.push(`local ${method} ${p} ${res.status}: ${text}`);
  return { status: res.status, body: text ? (JSON.parse(text) as Rec) : {} };
}

async function openLaptop(dir: string) {
  const p = await openPGlite(path.join(dir, "db"));
  await applyMigrations(pgliteMigrationExecutor(p), await readMigrationsDir(offlineMigrationsDir()));
  const client = wrapOfflineClient(
    new PrismaClient({
      adapter: { provider: "postgres", adapterName: "@electric-sql/pglite", connect: async () => new PrismaPGlite(p).connect() },
      omit: SYNC_COLUMNS_OMIT,
    } as never),
  ) as unknown as PrismaClient;
  return { pg: p, client };
}

const storedConnection = async () => JSON.parse((await laptop.appSetting.findUniqueOrThrow({ where: { key: CONNECTION_SETTING_KEY } })).value) as Rec;

describe.skipIf(!haveDb)("finding 71 (b)/(c): the token is bound to its server and never shown", () => {
  const capture: string[] = [];
  const restore: (() => void)[] = [];

  beforeAll(async () => {
    const user = await db.user.create({ data: { email: `${RUN}@example.invalid`, name: "Token Arbiter", role: "ARBITER" } });
    serverUserId = user.id;
    hoisted.session.user = { id: user.id, role: "ARBITER" };
    const minted = await createApiTokenForUser({ id: user.id, email: user.email, name: user.name, role: user.role } as never, {
      name: "marker laptop",
      scope: "READ_WRITE",
      allowDestructive: false,
      expiresInDays: 30,
    } as never);
    if (!minted.ok) throw new Error("token not minted");
    token = minted.plaintext;
    tokenId = (await db.apiToken.findFirstOrThrow({ where: { userId: user.id }, select: { id: true } })).id;

    dataDir = mkdtempSync(path.join(os.tmpdir(), "p3b-tok-"));
    ({ pg, client: laptop } = await openLaptop(dataDir));
    const owner = await laptop.user.create({ data: { email: "owner@offline.local", name: "Local Owner", role: "ADMIN" } });
    ctx = {
      client: laptop,
      ownerId: owner.id,
      device: "p3b-token-laptop",
      info: { installationId: randomUUID(), appVersion: "p3b-test", os: "linux-x64" },
      key: randomBytes(32),
      safetyDir: path.join(dataDir, "sync-safety"),
      appDatabase: false,
      fetchImpl: serverFetch as typeof fetch,
      sleepImpl: async () => undefined,
    };
    hoisted.ctx = ctx;

    // Every log line of this process from here on.
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      const spy = vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        capture.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
      });
      restore.push(() => spy.mockRestore());
    }
    for (const stream of [process.stdout, process.stderr]) {
      const original = stream.write.bind(stream);
      stream.write = ((chunk: unknown, ...rest: unknown[]) => {
        capture.push(String(chunk));
        return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof stream.write;
      restore.push(() => {
        stream.write = original as typeof stream.write;
      });
    }
  }, 180_000);

  afterAll(async () => {
    for (const r of restore) r();
    if (process.env.TOKEN_TEST_DUMP) (await import("node:fs")).writeFileSync(process.env.TOKEN_TEST_DUMP, capture.join("\n"));
    if (!haveDb) return;
    const mine = await db.tournament.findMany({ where: { OR: [{ id: { in: createdServer } }, { createdById: serverUserId }] }, select: { id: true } });
    for (const t of mine) await deleteTournamentAsTheRouteDoes(t.id);
    await db.apiToken.deleteMany({ where: { userId: serverUserId } });
    await db.user.deleteMany({ where: { id: serverUserId } });
    await laptop?.$disconnect();
    await pg?.close();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });

  test("(b) connect takes URL + token together; a URL without a token, or a token that fails at a new URL, changes nothing", async () => {
    expect((await local(connectionRoute.PUT, "PUT", "/api/offline/local/connection", { baseUrl: SERVER_A })).status).toBe(400);
    expect(await laptop.appSetting.count({ where: { key: CONNECTION_SETTING_KEY } })).toBe(0);
    const ok = await local(connectionRoute.PUT, "PUT", "/api/offline/local/connection", { baseUrl: SERVER_A, token });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const before = await storedConnection();
    // Another URL with a wrong token: verified first, refused, the stored connection untouched.
    const bad = await local(connectionRoute.PUT, "PUT", "/api/offline/local/connection", { baseUrl: SERVER_B, token: `opk_${"1".repeat(64)}` });
    expect(bad.status).not.toBe(200);
    expect(bad.body.code).toBeTruthy();
    expect(await storedConnection()).toEqual(before);
    // An http URL that is not loopback is refused before any request.
    const n = fetchLog.length;
    expect((await local(connectionRoute.PUT, "PUT", "/api/offline/local/connection", { baseUrl: "http://evil.example", token })).status).toBeGreaterThanOrEqual(400);
    expect(fetchLog.length).toBe(n);
    expect(await storedConnection()).toEqual(before);
  }, 60_000);

  test("(b) a URL in the body of the other local routes is ignored: every request goes to the stored server", async () => {
    const tid = (await driver.createTournament(new TournamentBuilder().swiss().withRounds(5).withName(`${RUN} bound`).build())).id;
    createdServer.push(tid);
    await driver.addPlayersBulk(tid, generatePlayers(6));
    fetchLog.length = 0;
    const list = await local(remoteRoute.GET, "GET", `/api/offline/local/remote?kind=tournament&baseUrl=${encodeURIComponent(SERVER_B)}`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const take = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "takeOffline", kind: "tournament", id: tid, baseUrl: SERVER_B, server: SERVER_B, token: "opk_x" });
    expect(take.status, JSON.stringify(take.body)).toBe(200);
    expect(fetchLog.length).toBeGreaterThan(0);
    expect(fetchLog.every((l) => l.split(" ")[1] === SERVER_A), fetchLog.join("\n")).toBe(true);
  }, 120_000);

  test("(b) the token is sealed with its URL: a stored URL changed behind connect's back opens nothing and sends nothing", async () => {
    const original = await storedConnection();
    await laptop.appSetting.update({ where: { key: CONNECTION_SETTING_KEY }, data: { value: JSON.stringify({ ...original, baseUrl: SERVER_B }) } });
    const n = fetchLog.length;
    await expect(connectedClient(ctx)).rejects.toMatchObject({ code: "TOKEN_UNREADABLE" });
    const res = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "fetchStatus", kind: "tournament", id: createdServer[0] });
    expect(res.body.code).toBe("TOKEN_UNREADABLE");
    expect(fetchLog.length).toBe(n);
    await laptop.appSetting.update({ where: { key: CONNECTION_SETTING_KEY }, data: { value: JSON.stringify(original) } });
    expect((await connectedClient(ctx)).baseUrl).toBe(SERVER_A);
  });

  test("(b) a tournament taken offline from one server is never pushed to another one the laptop is connected to now", async () => {
    const tid = createdServer[0];
    await laptop.tournament.update({ where: { id: tid }, data: { name: `${RUN} bound, edited` } });
    // Connected to server B (the same in-process server under another URL: a valid token there).
    expect((await local(connectionRoute.PUT, "PUT", "/api/offline/local/connection", { baseUrl: SERVER_B, token })).status).toBe(200);
    const n = fetchLog.length;
    await expect(pushTournament(ctx, tid, { checkin: false })).rejects.toMatchObject({ code: "OTHER_SERVER" });
    const viaRoute = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "push", kind: "tournament", id: tid });
    expect(viaRoute.body.code).toBe("OTHER_SERVER");
    expect(fetchLog.length).toBe(n);
    expect((await local(connectionRoute.PUT, "PUT", "/api/offline/local/connection", { baseUrl: SERVER_A, token })).status).toBe(200);
  }, 60_000);

  test("(c) push, then failing pushes (released online, network down, token revoked): the token appears in no output", async () => {
    const tid = createdServer[0];
    const pushed = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "push", kind: "tournament", id: tid });
    expect(pushed.status, JSON.stringify(pushed.body)).toBe(200);

    // Network down.
    await laptop.tournament.update({ where: { id: tid }, data: { name: `${RUN} bound, edited again` } });
    network.down = true;
    const down = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "push", kind: "tournament", id: tid });
    network.down = false;
    expect(down.status).toBeGreaterThanOrEqual(400);
    // A network failure has no way out to offer: a plain refusal (a toast and the row's status line).
    expect(down.body.code).toBe("NETWORK");
    expect(down.body.block).toBeUndefined();

    // Released online (break-glass): CHECKOUT_RELEASED.
    await db.$transaction((tx) => releaseCheckoutTx(tx, { tournamentId: tid, byId: serverUserId, reason: "lost laptop" }));
    const released = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "push", kind: "tournament", id: tid });
    expect(released.body.code).toBe("CHECKOUT_RELEASED");
    // Finding 73: a refusal with a way out is the explained block (upload as a new tournament).
    expect(released.status).toBe(409);
    expect((released.body.block as { code: string; workarounds: { id: string }[] }).code).toBe("SYNC_CHECKOUT_RELEASED");
    expect((released.body.block as { workarounds: { id: string }[] }).workarounds.map((w) => w.id)).toEqual(["uploadAsNew"]);

    // The token revoked online: 401.
    await db.apiToken.update({ where: { id: tokenId }, data: { revokedAt: new Date() } });
    const revoked = await local(syncRoute.POST, "POST", "/api/offline/local/sync", { action: "fetchStatus", kind: "tournament", id: tid });
    expect(revoked.status).toBeGreaterThanOrEqual(400);
    const check = await local(connectionRoute.GET, "GET", "/api/offline/local/connection?check=1");
    expect(check.status).toBeGreaterThanOrEqual(200);
    try {
      await pushTournament(ctx, tid, { checkin: false });
    } catch (err) {
      outputs.push(`thrown: ${String(err)} ${(err as Error).stack ?? ""} ${JSON.stringify(err)}`);
    }

    // The page's data (what /sync renders and serializes into its RSC payload).
    outputs.push(`page: ${JSON.stringify({ connection: await currentConnection(ctx), entries: await listLocalSync(ctx) })}`);
    outputs.push(`local get: ${JSON.stringify((await local(syncRoute.GET, "GET", "/api/offline/local/sync")).body)}`);
    // Stored state of the laptop: settings, tournaments' sync state, audit, safety snapshots.
    outputs.push(`laptop settings: ${JSON.stringify(await laptop.appSetting.findMany())}`);
    outputs.push(`laptop tournaments: ${JSON.stringify(await laptop.tournament.findMany({ select: { id: true, syncState: true, remoteBaseUrl: true } }))}`);
    outputs.push(`laptop audit: ${JSON.stringify(await laptop.tournamentAuditEvent.findMany())}`);
    outputs.push(`server audit: ${JSON.stringify(await db.tournamentAuditEvent.findMany({ where: { tournamentId: tid } }))}`);
    outputs.push(`server tournament: ${JSON.stringify(await db.tournament.findUnique({ where: { id: tid }, select: { syncState: true, checkedOutDevice: true } }))}`);
    const safetyDir = ctx.safetyDir ?? "";
    if (safetyDir && existsSync(safetyDir)) {
      for (const f of readdirSync(safetyDir, { recursive: true }) as string[]) {
        const p = path.join(safetyDir, f);
        try {
          outputs.push(readFileSync(p, "utf8"));
        } catch {
          /* a directory */
        }
      }
    }

    const all = [...outputs, ...capture];
    expect(all.length).toBeGreaterThan(10);
    // The marker: the whole token, and its secret part alone.
    const secret = token.slice(-24);
    const hits = all.filter((s) => s.includes(token) || s.includes(secret));
    expect(hits.map((h) => h.slice(0, 200))).toEqual([]);
    // The failing pushes were logged (so the log was searched, not empty).
    expect(capture.some((l) => l.includes("[offline-sync]"))).toBe(true);
  }, 120_000);
});
