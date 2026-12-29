/**
 * The binary on the venue network, second part (docs/plans/offline-single-
 * binary.md, findings 87 / 88): runs in the LAN pass after `lan.spec.ts`, in
 * the same home (the stored LAN port is the one `lan.spec.ts` used).
 *
 * - 87a: with arbiter sign-in from other devices ON — an ARBITER signs in from
 *   the LAN address and reaches the tournament it collaborates on; the local
 *   owner (ADMIN, password from `admin.yml`) cannot sign in from the LAN; the
 *   owner's session minted on loopback and replayed from the LAN is dropped;
 *   the owner's routes answer 403.
 * - 87b: online play over the LAN address: two slip sessions, the SSE stream,
 *   a move of one arrives at the other, chat, the result settles.
 * - 87d: page-level refusals for a LAN peer (dashboard → sign-in, owner pages
 *   403, a foreign read-only arbiter's access-slip page 404).
 * - 88: the route sweep — every loopback-only route (GET + POST + its own
 *   methods) and every admin-only route from the LAN, with no session, the
 *   replayed owner session and an ARBITER session: never answered; a sample
 *   of the public and arbiter routes answered as their class says.
 * - 87e: the proxy's added time per request with arbiter sign-in on (the JWT
 *   decode) vs off, 500 requests each.
 * - 87c: the stored port busy (Linux: held by this test; Windows: another
 *   `--port`) → the console (Linux) and the Offline & Sync card warn, the
 *   slips page names the slips printed for the old address and re-issues them
 *   (a code is stored only as a hash: reprint = new codes); a code typed at
 *   the new address still signs in; the old address refuses the connection.
 */
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { chromium, request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { binaryEnv, binaryHost, measurements, saveMeasurements, type BinaryHost, type Started } from "../../helpers/binary";
import { pairingResult, playLine, pollUntil, SCHOLARS_MATE, startRoundOk, Visitor } from "../../helpers/online-play";
import { currentLanAddresses } from "../../../src/lib/offline/lan-addresses";
import { lanRouteRule, sampleLanPath } from "../../../src/lib/offline/lan-routes";
import { appFiles } from "../../../src/lib/offline/__tests__/helpers/app-tree";

test.describe.configure({ mode: "serial" });
test.setTimeout(900_000);
test.skip(process.env.E2E_BINARY_LAN !== "1", "the LAN pass of ./e2e/run.sh --driver binary (E2E_BINARY_LAN=1)");

const { target } = binaryEnv();
const WIN = target === "win-x64";
const TAG = WIN ? "win-x64" : "linux-x64";
/** The port lan.spec.ts used and stored (Windows: a forwarded guest port, 13000–13004 → 3000–3004). */
const STORED_PORT = WIN ? 3002 : Number(process.env.E2E_BINARY_LAN_PORT ?? 3614);
const MOVED_PORT = STORED_PORT + 1;
const linuxAddress = WIN ? null : (currentLanAddresses().find((a) => !a.virtual) ?? currentLanAddresses()[0])?.address ?? null;
const lanBase = (port: number) => (WIN ? `http://127.0.0.1:${10000 + port}` : `http://${linuxAddress}:${port}`);
let LAN = lanBase(STORED_PORT);

type WinHost = BinaryHost & { psRun(body: string, timeoutMs?: number): Promise<{ code: number; stdout: string; stderr: string }> };

let host: BinaryHost;
let running: Started;
let ownerCtx: APIRequestContext;
let owner: ApiDriver;
let ownerCookie = "";
const arbiter = { email: `lan-sweep-arbiter-${Date.now().toString(36)}@example.test`, password: "", cookie: "", id: "" };
const foreign = { email: `lan-sweep-foreign-${Date.now().toString(36)}@example.test`, password: "", cookie: "" };
let tournament = { id: "", slug: "" };

interface Answer {
  status: number;
  text: string;
  location: string | null;
  setCookies: string[];
}

/** A request from "another device" (the LAN address); a mutation carries this server's Origin, as a page would. */
async function lan(path: string, init: { method?: string; cookie?: string; body?: unknown; base?: string; headers?: Record<string, string> } = {}): Promise<Answer> {
  const method = init.method ?? "GET";
  const base = init.base ?? LAN;
  const headers: Record<string, string> = { Accept: "application/json", ...(init.headers ?? {}) };
  if (init.cookie) headers.cookie = init.cookie;
  if (!["GET", "HEAD"].includes(method)) headers.Origin = base;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${base}${path}`, { method, headers, redirect: "manual", body: init.body === undefined ? (["GET", "HEAD"].includes(method) ? undefined : "{}") : JSON.stringify(init.body), signal: AbortSignal.timeout(30_000) });
  return { status: res.status, text: method === "HEAD" ? "" : await res.text(), location: res.headers.get("location"), setCookies: res.headers.getSetCookie() };
}

const cookieOf = (setCookies: string[]) => setCookies.map((c) => c.split(";")[0]).join("; ");

/** Password sign-in through Auth.js's own endpoints, as the login form does; the session cookie, or "" when refused. */
async function signIn(base: string, email: string, password: string): Promise<{ cookie: string; role: string | null }> {
  const c = await playwrightRequest.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  try {
    const csrf = (await (await c.get("/api/auth/csrf")).json()) as { csrfToken: string };
    await c.post("/api/auth/callback/credentials", { form: { csrfToken: csrf.csrfToken, email, password, callbackUrl: `${base}/tournaments` }, maxRedirects: 0 });
    const session = (await (await c.get("/api/auth/session")).json()) as { user?: { role?: string } } | null;
    const cookie = (await c.storageState()).cookies.filter((k) => k.name.includes("session-token")).map((k) => `${k.name}=${k.value}`).join("; ");
    return { cookie: session?.user ? cookie : "", role: session?.user?.role ?? null };
  } finally {
    await c.dispose();
  }
}

/** A new account's temporary password must be changed before anything else (the proxy's redirect): done from the LAN. */
async function changePassword(cookie: string, current: string, next: string): Promise<string> {
  const r = await lan("/api/account/change-password", { method: "POST", cookie, body: { currentPassword: current, newPassword: next } });
  expect(r.status, r.text).toBe(200);
  const refreshed = cookieOf(r.setCookies.filter((c) => c.includes("session-token")));
  return refreshed || cookie;
}

async function readOwnerPassword(): Promise<{ email: string; password: string }> {
  const text = WIN
    ? (await (host as WinHost).psRun(`Get-Content -Raw -Encoding UTF8 -LiteralPath '${host.homePath("data", "admin.yml").replace(/'/g, "''")}'`)).stdout
    : fs.readFileSync(host.homePath("data", "admin.yml"), "utf8");
  const email = /^email:\s*"?([^"\n]+)"?/m.exec(text)?.[1]?.trim() ?? "";
  const password = /^password:\s*"?([^"\n]+)"?/m.exec(text)?.[1]?.trim() ?? "";
  expect(email && password, "admin.yml names the owner").toBeTruthy();
  return { email, password };
}

async function startOwner(args: string[]) {
  running = await host.start({ args });
  await ownerCtx?.dispose();
  ownerCtx = await playwrightRequest.newContext({ baseURL: running.baseUrl, extraHTTPHeaders: { Accept: "application/json" } });
  const u = new URL(running.signInLink);
  const res = await ownerCtx.get(`${running.baseUrl}${u.pathname}${u.search}`, { maxRedirects: 0 });
  expect([302, 303, 307]).toContain(res.status());
  owner = new ApiDriver(ownerCtx, running.baseUrl);
  owner.adoptCookies(res.headers()["set-cookie"] ?? "");
  ownerCookie = (await ownerCtx.storageState()).cookies.filter((k) => k.name.includes("session-token")).map((k) => `${k.name}=${k.value}`).join("; ");
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

/** 500 GETs of the cheapest route from the LAN over one keep-alive connection; ms per request. */
async function timeRequests(cookie: string | null, n = 500): Promise<{ p50: number; p95: number }> {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const u = new URL(LAN);
  const one = () =>
    new Promise<number>((resolve, reject) => {
      const t0 = process.hrtime.bigint();
      const req = http.request({ host: u.hostname, port: u.port, path: "/api/health", agent, headers: cookie ? { cookie } : {} }, (res) => {
        res.resume();
        res.on("end", () => resolve(Number(process.hrtime.bigint() - t0) / 1e6));
      });
      req.on("error", reject);
      req.end();
    });
  for (let i = 0; i < 30; i += 1) await one(); // warm-up
  const ms: number[] = [];
  for (let i = 0; i < n; i += 1) ms.push(await one());
  agent.destroy();
  ms.sort((a, b) => a - b);
  return { p50: Number(percentile(ms, 50).toFixed(3)), p95: Number(percentile(ms, 95).toFixed(3)) };
}

test.beforeAll(async () => {
  host = binaryHost();
  if (!WIN) test.skip(!linuxAddress, "this PC has no non-loopback IPv4 address");
});

test.afterAll(async () => {
  await ownerCtx?.dispose();
  if (host && (await host.serverProcesses()) > 0) await host.stop();
  saveMeasurements();
});

test("87a: arbiter sign-in on — an ARBITER from the LAN reaches its tournament; the owner never, not by password and not by a replayed cookie", async () => {
  await startOwner(["--lan"]);
  if (!WIN) expect(running.output).toContain(LAN);
  // Two arbiters made by the owner; the first collaborates on the owner's tournament, the second does not.
  for (const who of [arbiter, foreign]) {
    const made = await owner.rawRequest("POST", "/api/admin/users", { email: who.email, name: who === arbiter ? "LAN Arbiter" : "Foreign Arbiter", role: "ARBITER" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    who.password = (made.body as { tempPassword: string }).tempPassword;
    if (who === arbiter) arbiter.id = (made.body as { user: { id: string } }).user.id;
  }
  const slug = `lan-sweep-${Date.now().toString(36)}`;
  const t = await owner.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withResultEntryMode("DIRECT_SUBMIT").build());
  tournament = { id: t.id, slug };
  await owner.addPlayersBulk(t.id, generatePlayers(4));
  expect((await owner.rawRequest("POST", `/api/tournaments/${t.id}/collaborators`, { userId: arbiter.id, permission: "FULL" })).status).toBe(201);

  // Off (the default): nobody signs in from the LAN.
  expect((await signIn(LAN, arbiter.email, arbiter.password)).cookie).toBe("");
  expect((await owner.rawRequest("PUT", "/api/offline/local/lan", { arbiterSignIn: true })).status).toBe(200);

  // The ARBITER from the LAN (a new account changes its temporary password first, from the LAN too).
  const a = await signIn(LAN, arbiter.email, arbiter.password);
  expect(a.role).toBe("ARBITER");
  arbiter.cookie = await changePassword(a.cookie, arbiter.password, `${arbiter.password}-lan`);
  const got = await lan(`/api/tournaments/${t.id}`, { cookie: arbiter.cookie });
  expect(got.status, got.text).toBe(200);
  expect(JSON.parse(got.text).id).toBe(t.id);
  const page = await lan(`/tournaments/${t.id}`, { cookie: arbiter.cookie, headers: { Accept: "text/html" } });
  expect(page.status).toBe(200);
  const f = await signIn(LAN, foreign.email, foreign.password);
  foreign.cookie = await changePassword(f.cookie, foreign.password, `${foreign.password}-lan`);

  // The owner (ADMIN): its own password from the LAN — refused.
  const ownerLogin = await readOwnerPassword();
  expect(await signIn(running.baseUrl, ownerLogin.email, ownerLogin.password)).toMatchObject({ role: "ADMIN" }); // on loopback: yes
  expect(await signIn(LAN, ownerLogin.email, ownerLogin.password)).toEqual({ cookie: "", role: null });
  // The owner's loopback cookie replayed from the LAN: dropped (anonymous), the owner's routes 403.
  const session = await lan("/api/auth/session", { cookie: ownerCookie });
  expect(session.text).not.toContain("@");
  expect((await lan("/api/tournaments", { cookie: ownerCookie })).status).toBe(401);
  expect((await lan(`/api/tournaments/${t.id}`, { cookie: ownerCookie })).status).toBe(401);
  for (const p of ["/api/admin/users", "/api/offline/local/lan", "/api/me/tokens", "/sync", "/admin/users", "/account/tokens"]) {
    for (const cookie of [ownerCookie, arbiter.cookie]) {
      const r = await lan(p, { cookie });
      expect(r.status, `${p}`).toBe(403);
      expect(r.text).toContain("LOOPBACK_ONLY");
    }
  }
  measurements[`${TAG}.lanSweep.ownerFromLan`] = "password refused, cookie dropped, owner routes 403";
});

test("87d: pages for a LAN peer — dashboard to the sign-in, owner pages 403, a foreign read-only arbiter's slip page 404", async () => {
  const html = { Accept: "text/html" };
  for (const p of ["/tournaments", `/tournaments/${tournament.id}`, `/tournaments/${tournament.id}/players/access-slips`, "/rating-lists", "/tournaments/new"]) {
    const r = await lan(p, { headers: html });
    expect(r.status, p).toBe(307);
    expect(new URL(r.location!, LAN).pathname, p).toBe("/login");
  }
  for (const p of ["/sync", "/admin", "/admin/users", "/admin/system", "/account/tokens"]) {
    const r = await lan(p, { headers: html, cookie: arbiter.cookie });
    expect(r.status, p).toBe(403);
  }
  // A foreign arbiter (read-only view of every tournament): the overview opens, the slips (credentials) do not.
  expect((await lan(`/tournaments/${tournament.id}`, { headers: html, cookie: foreign.cookie })).status).toBe(200);
  // notFound() after the layout started streaming: Next answers 200 with its 404 marker and no page content.
  const slipsPage = await lan(`/tournaments/${tournament.id}/players/access-slips`, { headers: html, cookie: foreign.cookie });
  expect(slipsPage.status === 404 || slipsPage.text.includes("NEXT_HTTP_ERROR_FALLBACK;404"), `status ${slipsPage.status}`).toBe(true);
  expect(slipsPage.text).not.toContain("slip-count");
  expect((await lan(`/api/tournaments/${tournament.id}/walkin-slips`, { cookie: foreign.cookie })).status).toBe(403);
  // The collaborator's slip page opens.
  expect((await lan(`/tournaments/${tournament.id}/players/access-slips`, { headers: html, cookie: arbiter.cookie })).status).toBe(200);
});

test("88: the route sweep from the LAN — loopback-only and admin-only routes never answer; the other classes as classified", async () => {
  // Every route file (the unit ratchet pins each API route's methods; here every method a handler could export).
  const routes = appFiles().map((f) => ({ path: f.path, methods: f.kind === "api" ? ["GET", "POST", "PUT", "PATCH", "DELETE"] : f.kind === "page" ? ["GET", "POST"] : ["GET"] }));
  const sessions: Array<[string, string | undefined]> = [
    ["none", undefined],
    ["owner (replayed)", ownerCookie],
    ["ARBITER", arbiter.cookie],
  ];
  const reachable: string[] = [];
  let requests = 0;
  for (const r of routes) {
    const cls = lanRouteRule(r.path)!.class;
    const sample = sampleLanPath(r.path).replace(/x1/g, cls.kind === "public" ? "x1" : tournament.id);
    const methods = [...new Set([...r.methods, "GET", "POST"])];
    if (cls.kind === "loopback-only") {
      for (const method of methods) {
        for (const [label, cookie] of sessions) {
          const a = await lan(sample, { method, cookie });
          requests += 1;
          if (a.status !== 403 || !a.text.includes("LOOPBACK_ONLY")) reachable.push(`${method} ${r.path} [${label}] → ${a.status}`);
        }
      }
    } else if (cls.kind === "session" && cls.lanRoles.length === 0) {
      for (const method of methods) {
        for (const [label, cookie] of sessions) {
          const a = await lan(sample, { method, cookie });
          requests += 1;
          if (a.status < 300 || (a.status >= 300 && a.status < 400 && !(a.location ?? "").includes("/login"))) reachable.push(`${method} ${r.path} [${label}] → ${a.status}`);
        }
      }
    } else if (cls.kind === "secret") {
      const a = await lan(sample, { method: "POST" });
      requests += 1;
      if (a.status !== 401) reachable.push(`POST ${r.path} → ${a.status}`);
    }
  }
  measurements[`${TAG}.lanSweep.requests`] = requests;
  expect(reachable, "routes a LAN peer reached that it must not").toEqual([]);

  // Samples of the other classes.
  expect((await lan(`/public/tournaments/${tournament.slug}`, { headers: { Accept: "text/html" } })).status).toBe(200);
  expect((await lan(`/public/kiosk/${tournament.slug}`, { headers: { Accept: "text/html" } })).status).toBe(200);
  expect((await lan(`/api/public/tournaments/${tournament.slug}/tournament.json`)).status).toBe(200);
  expect((await lan("/api/auth/csrf")).status).toBe(200); // the sign-in stays open
  expect((await lan(`/api/tournaments/${tournament.id}/players`)).status).toBe(401); // arbiter class, no session
  expect((await lan(`/api/tournaments/${tournament.id}/players`, { cookie: arbiter.cookie })).status).toBe(200);
  expect((await lan(`/api/tournaments/${tournament.id}/players`, { cookie: ownerCookie })).status).toBe(401);
  // Admin-tier work refused to an ARBITER: rating-list import / deletion, the list sync.
  expect((await lan("/api/rating-lists/x1", { method: "DELETE", cookie: arbiter.cookie })).status).toBeGreaterThanOrEqual(400);
  // The list sync is off in the offline profile (409, the explained "not in the offline app") — refused before any role check.
  const dwzSync = await lan("/api/rating-lists/dwz-sync", { method: "POST", cookie: arbiter.cookie });
  expect([403, 409], dwzSync.text).toContain(dwzSync.status);
  // Backup / restore / export of a tournament: the collaborator yes, anonymous and the replayed owner no.
  for (const p of [`/api/tournaments/${tournament.id}/export/backup`, `/api/tournaments/${tournament.id}/backups`]) {
    expect((await lan(p, { cookie: arbiter.cookie })).status, p).toBe(200);
    expect((await lan(p)).status, p).toBe(401);
    expect((await lan(p, { cookie: ownerCookie })).status, p).toBe(401);
  }
  // A Server Action posts to a page URL: cross-origin refused like any mutation; same-origin without a session does nothing.
  const action = await fetch(`${LAN}/tournaments`, { method: "POST", redirect: "manual", headers: { "Next-Action": "0".repeat(40), Origin: "http://192.168.1.77:8080", cookie: arbiter.cookie, "Content-Type": "text/plain" }, body: "[]" });
  expect(action.status).toBe(403);
  // The kiosk's anonymous result submit: same-origin only.
  const kioskCross = await fetch(`${LAN}/api/public/tournaments/${tournament.slug}/kiosk/submit-result`, { method: "POST", headers: { Origin: "http://evil.example", "Content-Type": "application/json" }, body: "{}" });
  expect(kioskCross.status).toBe(403);
  // Static files: Next's own assets yes; the data directory never (no route serves it).
  for (const p of ["/admin.yml", "/data/admin.yml", "/lan.json", "/api/public/images/..%2F..%2Fadmin.yml", "/_next/static/..%2F..%2Fadmin.yml"]) {
    const r = await lan(p);
    expect(r.text, p).not.toMatch(/password:/);
    expect(r.status, p).toBeGreaterThanOrEqual(400);
  }
});

test("87b: online play over the LAN address — two slip sessions, the SSE stream, a move arrives, chat, the result settles", async () => {
  const slug = `lan-online-${Date.now().toString(36)}`;
  const t = await owner.createTournament({ ...new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(), onlinePlay: true, onlineBaseMinutes: 5, onlineIncrementSeconds: 0, onlineChatEnabled: true });
  await owner.addPlayersBulk(t.id, generatePlayers(2));
  const round = await owner.generateRound(t.id);
  const pairing = round.pairings!.find((p) => p.blackPlayerId)!;
  await startRoundOk(owner, t.id, 1, 1);
  const issued = await owner.rawRequest("POST", `/api/tournaments/${t.id}/walkin-slips`, { only: "all" });
  const slips = (issued.body as { slips: { playerId: string; code: string }[] }).slips;
  const visitorOf = async (playerId: string) => {
    const r = await lan(`/api/public/tournaments/${slug}/portal/slip`, { method: "POST", body: { code: slips.find((s) => s.playerId === playerId)!.code } });
    expect(r.status, r.text).toBe(200);
    return new Visitor(slug, cookieOf(r.setCookies), playerId, LAN);
  };
  const white = await visitorOf(pairing.whitePlayerId!);
  const black = await visitorOf(pairing.blackPlayerId!);
  const mine = await white.mine();
  expect(mine.status, mine.text).toBe(200);
  const gameId = mine.body.games[0].id;
  expect(mine.body.games[0].seat).toBe("WHITE");

  const stream = await black.openStream(gameId);
  try {
    const first = await white.move(gameId, "e2e4");
    expect(first.status, first.text).toBe(200);
    const seen = await stream.waitFor((e) => JSON.stringify(e.data).includes("e2e4") || JSON.stringify(e.data).includes("e4"), 15_000);
    expect(seen).toBeTruthy();
  } finally {
    stream.close();
  }
  expect((await black.say(gameId, "good luck from the LAN")).status).toBe(201);
  const chat = await white.chat(gameId);
  expect(chat.body.messages.map((m) => m.text)).toContain("good luck from the LAN");
  // The rest of the scholar's mate (e2e4 already played).
  const end = await playLine(black, white, gameId, SCHOLARS_MATE.slice(1)); // Black moves next
  expect(end.result).toBe("WHITE_WIN");
  await pollUntil(async () => (await pairingResult(owner, t.id, 1, pairing.id)) === "WHITE_WIN", 15_000);
});

test("87e: the proxy's added time per request with arbiter sign-in on (JWT decode) vs off — 500 requests each", async () => {
  const anonymous = await timeRequests(null);
  const on = await timeRequests(arbiter.cookie); // decode → ARBITER kept
  expect((await owner.rawRequest("PUT", "/api/offline/local/lan", { arbiterSignIn: false })).status).toBe(200);
  const off = await timeRequests(arbiter.cookie); // no decode, the cookie dropped
  expect((await owner.rawRequest("PUT", "/api/offline/local/lan", { arbiterSignIn: true })).status).toBe(200);
  const result = { anonymous, signInOff: off, signInOn: on, addedP50: Number((on.p50 - off.p50).toFixed(3)), addedP95: Number((on.p95 - off.p95).toFixed(3)) };
  measurements[`${TAG}.lanSweep.proxyCostMs`] = result;
  console.log(`[87e] ${TAG} proxy cost (ms): ${JSON.stringify(result)}`);
  // The decode is cached per cookie value (finding 87e) when it costs more than ~2 ms; either way it stays small.
  expect(result.addedP50).toBeLessThan(5);
});

test("87c: the stored port busy — the console and the card warn; the slips page names the slips printed for the old address and prints new ones", async () => {
  // Slips printed now, for the stored port.
  const issued = await owner.rawRequest("POST", `/api/tournaments/${tournament.id}/walkin-slips`, { only: "all" });
  const before = issued.body as { link: { base: string }; slips: { playerId: string; code: string; accessUrl: string }[] };
  expect(new URL(before.slips[0].accessUrl).port).toBe(String(STORED_PORT));
  await host.stop();

  let blocker: net.Server | null = null;
  if (!WIN) {
    // Another program holds the stored port.
    blocker = net.createServer((s) => s.destroy());
    await new Promise<void>((resolve) => blocker!.listen(STORED_PORT, "0.0.0.0", resolve));
    await startOwner(["--lan"]);
    expect(running.output).toContain(`Port ${STORED_PORT} is in use`);
    expect(running.output).toContain(`port ${MOVED_PORT}`);
  } else {
    // Windows: the same state through another port for this start (no second program in the guest).
    await startOwner(["--lan", "--port", String(MOVED_PORT)]);
  }
  try {
    LAN = lanBase(MOVED_PORT);
    expect((await fetch(`${LAN}/api/health`, { signal: AbortSignal.timeout(20_000) })).status).toBe(200);
    // The status says which slips name another address now.
    const status = await owner.rawRequest("GET", `/api/tournaments/${tournament.id}/walkin-slips`);
    const s = status.body as { link: { base: string }; slips: { playerId: string; printedFor: string | null }[] };
    expect(new URL(s.link.base).port).toBe(String(MOVED_PORT));
    expect(s.slips.length).toBe(before.slips.length);
    for (const slip of s.slips) expect(slip.printedFor).toBe(before.link.base);
    // The code still works when typed at the new address (it does not depend on the port).
    const typed = await lan(`/api/public/tournaments/${tournament.slug}/portal/slip`, { method: "POST", body: { code: before.slips[0].code } });
    expect(typed.status, typed.text).toBe(200);

    // In the browser, on this computer: the card and the slips page.
    const browser = await chromium.launch();
    try {
      const ctx = await browser.newContext();
      await ctx.addCookies((await ownerCtx.storageState()).cookies.map((c) => ({ ...c })));
      await ctx.addCookies([{ name: "NEXT_LOCALE", value: "en", url: running.baseUrl }]);
      const page = await ctx.newPage();
      await page.goto(`${running.baseUrl}/sync`);
      await expect(page.getByTestId("sync-lan-port-moved")).toContainText(String(STORED_PORT), { timeout: 60_000 });
      await page.goto(`${running.baseUrl}/tournaments/${tournament.id}/players/access-slips`);
      await expect(page.getByTestId("slip-address-changed")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("slip-address-changed")).toContainText(`:${STORED_PORT}`);
      await expect(page.getByTestId("slip-printed-elsewhere")).toHaveCount(before.slips.length);
      await host.screenshot?.("lan-slips-address-changed").catch(() => undefined);
      await page.screenshot({ path: `test-results/qa-access-slips/slips-address-changed-${TAG}.png`, fullPage: true });
      await page.getByTestId("slip-reprint-elsewhere").click();
      await expect(page.getByTestId("slip-cell")).toHaveCount(before.slips.length, { timeout: 30_000 });
      await expect(page.getByTestId("slip-address-changed")).toHaveCount(0);
      await ctx.close();
    } finally {
      await browser.close();
    }
    // Re-issued: new codes for the new address, the old codes are gone.
    const after = await owner.rawRequest("GET", `/api/tournaments/${tournament.id}/walkin-slips`);
    for (const slip of (after.body as { slips: { printedFor: string | null }[] }).slips) expect(new URL(slip.printedFor!).port).toBe(String(MOVED_PORT));
    expect((await lan(`/api/public/tournaments/${tournament.slug}/portal/slip`, { method: "POST", body: { code: before.slips[1].code } })).status).toBe(401);
  } finally {
    if (blocker) await new Promise<void>((resolve) => blocker!.close(() => resolve()));
  }
  if (!WIN) {
    // The old QR code's address: nothing listens there now — the phone's browser cannot connect.
    const old = await fetch(`${lanBase(STORED_PORT)}/api/health`, { signal: AbortSignal.timeout(10_000) }).then((r) => `status ${r.status}`, (e: Error) => String((e as Error & { cause?: { code?: string } }).cause?.code ?? e));
    expect(old).toBe("ECONNREFUSED");
  }
  await host.stop();
});
