/**
 * The binary on the venue network (docs/plans/offline-single-binary.md,
 * Phase 4): `--lan`, reached from "another device" through a non-loopback
 * address — Linux: this PC's own LAN address (the run is outside the
 * no-network namespace: the binary needs a real interface); Windows: the
 * QEMU forward host 127.0.0.1:1300x → guest NIC :300x, so the guest sees the
 * peer 10.0.2.2 — and from this computer through loopback.
 *
 * Proven per target: the console lists the address(es) (Windows: the
 * firewall steps); the LAN address answers; the local owner's routes, the
 * owner's session and API tokens refuse a non-loopback peer; a foreign Host
 * (DNS rebinding) and a cross-origin POST are refused; in a real browser on
 * the LAN address: the kiosk opens, a scanned slip signs in, a result is
 * submitted, arbiter routes refuse; arbiter password sign-in from the LAN
 * only while the owner allows it, never an admin-tier account.
 * Windows first: what the default firewall does on the first `--lan` start.
 *
 * Its own pass of `./e2e/run.sh --driver binary [--target win-x64]`
 * (E2E_BINARY_LAN=1, fresh home); skipped in the other passes.
 */
import http from "node:http";
import { chromium, request as playwrightRequest, test, expect, type APIRequestContext } from "@playwright/test";
import { ApiDriver } from "../../drivers/api-driver";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { binaryEnv, binaryHost, measurements, saveMeasurements, type BinaryHost, type Started } from "../../helpers/binary";
import { currentLanAddresses } from "../../../src/lib/offline/lan-addresses";

test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);
test.skip(process.env.E2E_BINARY_LAN !== "1", "the LAN pass of ./e2e/run.sh --driver binary (E2E_BINARY_LAN=1)");

const { target } = binaryEnv();
const WIN = target === "win-x64";
/** Windows: a guest port QEMU forwards from the host (13000–13004 → 3000–3004). Linux: a free port of the 3610+ range. */
const LAN_PORT = WIN ? 3002 : Number(process.env.E2E_BINARY_LAN_PORT ?? 3614);
const linuxAddress = WIN ? null : (currentLanAddresses().find((a) => !a.virtual) ?? currentLanAddresses()[0])?.address ?? null;
/** Where "another device" reaches the binary. */
const LAN_BASE = WIN ? `http://127.0.0.1:${10000 + LAN_PORT}` : `http://${linuxAddress}:${LAN_PORT}`;

type WinHost = BinaryHost & { psRun(body: string, timeoutMs?: number): Promise<{ code: number; stdout: string; stderr: string }> };

let host: BinaryHost;
let running: Started;
let ownerCtx: APIRequestContext;
let owner: ApiDriver;

async function fetchWithin(url: string, ms: number, init: RequestInit = {}): Promise<{ status: number; text: string } | { error: string }> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
    return { status: res.status, text: await res.text() };
  } catch (e) {
    return { error: String((e as Error).cause ?? e) };
  }
}

/** A raw GET with a chosen Host header (fetch refuses to set one). */
function getWithHost(base: string, path: string, hostHeader: string): Promise<{ status: number; body: string }> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, path, method: "GET", headers: { Host: hostHeader } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function signInOwner(link: string, base: string) {
  const c = await playwrightRequest.newContext({ baseURL: base, extraHTTPHeaders: { Accept: "application/json" } });
  const u = new URL(link);
  const res = await c.get(`${base}${u.pathname}${u.search}`, { maxRedirects: 0 });
  expect([302, 303, 307]).toContain(res.status());
  const setCookie = res.headers()["set-cookie"] ?? "";
  const d = new ApiDriver(c, base);
  d.adoptCookies(setCookie);
  return { ctx: c, driver: d, setCookie };
}

/** Password sign-in through Auth.js's own endpoints, as the login form does (same origin). */
async function passwordSignIn(base: string, email: string, password: string): Promise<{ user: { role?: string } | null }> {
  const c = await playwrightRequest.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  try {
    const csrf = (await (await c.get("/api/auth/csrf")).json()) as { csrfToken: string };
    await c.post("/api/auth/callback/credentials", { form: { csrfToken: csrf.csrfToken, email, password, callbackUrl: `${base}/tournaments` }, maxRedirects: 0 });
    const session = (await (await c.get("/api/auth/session")).json()) as { user?: { role?: string } } | null;
    return { user: session?.user ?? null };
  } finally {
    await c.dispose();
  }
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

test("Windows: the first --lan start with the default firewall — what happens, and the rule that lets other devices in", async () => {
  test.skip(!WIN, "Windows only");
  const win = host as WinHost;
  const first = await host.start({ args: ["--lan", "--port", String(LAN_PORT)] });
  expect(first.output).toContain("netsh advfirewall firewall add rule");
  // Finding 84: the exe carries its own version resource — the question and the rules name OpenPairing.
  expect(first.output).toMatch(/["„]OpenPairing["“]/);
  expect(first.output).not.toContain("Node.js JavaScript Runtime");
  await new Promise((r) => setTimeout(r, 8000));
  await host.screenshot("lan-firewall-first-start");
  const facts = await win.psRun(`
$conn = Get-NetTCPConnection -LocalPort ${LAN_PORT} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
$proc = if ($conn) { Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue } else { $null }
"listen: " + ($conn.LocalAddress) + " pid " + ($conn.OwningProcess) + " path " + ($proc.Path)
$vi = if ($proc) { (Get-Item -LiteralPath $proc.Path).VersionInfo } else { $null }
"version: ProductName=" + $vi.ProductName + " | FileDescription=" + $vi.FileDescription + " | CompanyName=" + $vi.CompanyName + " | FileVersion=" + $vi.FileVersion
"network category: " + ((Get-NetConnectionProfile | ForEach-Object { $_.NetworkCategory }) -join ',')
"prompt window: " + ((Get-Process | Where-Object { $_.MainWindowTitle -match 'Security Alert|Windows Security|Firewall' } | ForEach-Object { $_.ProcessName + ':' + $_.MainWindowTitle }) -join ' | ')
$rules = Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue | Where-Object { $proc -and $_.Program -eq $proc.Path } | Get-NetFirewallRule
foreach ($r in $rules) { "rule: " + $r.DisplayName + " | " + $r.Direction + " | " + $r.Action + " | " + $r.Profile + " | enabled " + $r.Enabled }
"rules for the program: " + @($rules).Count
`);
  const reach = await fetchWithin(`${LAN_BASE}/api/health`, 8000);
  measurements["win-x64.lan.firstStartFirewall"] = facts.stdout.trim().split(/\r?\n/);
  measurements["win-x64.lan.firstStartReachable"] = "status" in reach ? reach.status : reach.error;
  console.log(`[p4] first --lan start, default firewall:\n${facts.stdout}\nreached from another device: ${JSON.stringify(reach)}`);
  expect(/path (\S.*)$/m.exec(facts.stdout)?.[1]?.trim() ?? "", "the listening program").not.toBe("");
  // File properties and the rules Windows added for the program (finding 84).
  expect(facts.stdout).toContain("ProductName=OpenPairing | FileDescription=OpenPairing | CompanyName=OpenPairing");
  const ruleNames = [...facts.stdout.matchAll(/^rule: ([^|]+?) \|/gm)].map((m) => m[1]);
  expect(ruleNames.length, "Windows added rules for the program").toBeGreaterThan(0);
  expect(new Set(ruleNames)).toEqual(new Set(["OpenPairing"]));
  await host.stop();
  // The test machine's administrator runs exactly the two lines the console offers (the product never changes a rule).
  const lines = first.output.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith("netsh advfirewall"));
  expect(lines.map((l) => l.split(" ")[3])).toEqual(["delete", "add"]);
  expect(lines[0]).toContain("name=all program=");
  // As typed into an administrator Command Prompt: a .cmd file, stopped at the first failing line.
  const script = ["@echo off", ...lines.flatMap((l) => [l, "if errorlevel 1 exit /b 1"])].join("\r\n");
  const rule = await win.psRun(`Set-Content -LiteralPath C:\\op\\firewall.cmd -Encoding ASCII -Value @'\n${script}\n'@\ncmd /c C:\\op\\firewall.cmd\nexit $LASTEXITCODE`);
  expect(rule.code, rule.stderr).toBe(0);
  measurements["win-x64.lan.allowRule"] = rule.stdout.trim();
});

test("--lan start: the console names the address other devices use; the LAN address answers", async () => {
  running = await host.start({ args: ["--lan", "--port", String(LAN_PORT)] });
  expect(running.output).toContain("Other devices on this network");
  expect(running.output).toContain("Plain http on the network");
  if (WIN) {
    expect(running.output).toMatch(/http:\/\/10\.0\.2\.\d+:3002/);
    expect(running.output).toContain("netsh advfirewall firewall add rule");
  } else {
    expect(running.output).toContain(`http://${linuxAddress}:${LAN_PORT}`);
  }
  const health = await fetchWithin(`${LAN_BASE}/api/health`, 20_000);
  expect(health, JSON.stringify(health)).toMatchObject({ status: 200 });
  const s = await signInOwner(running.signInLink, running.baseUrl);
  ownerCtx = s.ctx;
  owner = s.driver;
  // The owner's sign-in link stays on loopback.
  expect(new URL(running.signInLink).hostname).toBe("127.0.0.1");
});

test("another device: owner routes, the owner's session, API tokens, a foreign Host and a cross-origin POST are refused", async () => {
  for (const path of ["/api/offline/local/lan", "/api/offline/demo-data", "/sync", "/admin/users", "/api/admin/users", "/api/mcp"]) {
    const r = await fetchWithin(`${LAN_BASE}${path}`, 15_000, { redirect: "manual" });
    expect(r, path).toMatchObject({ status: 403 });
    expect("text" in r ? r.text : "", path).toContain("LOOPBACK_ONLY");
  }
  // The same route from this computer: allowed (the owner is signed in).
  expect((await owner.rawRequest("GET", "/api/offline/local/lan")).status).toBe(200);
  // The owner's session cookie, carried to the LAN address: ignored there (never the owner from another device).
  const cookie = (await ownerCtx.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const asOwner = await fetchWithin(`${LAN_BASE}/api/auth/session`, 15_000, { headers: { cookie } });
  expect("text" in asOwner && asOwner.text).not.toContain("@");
  expect((await fetchWithin(`${LAN_BASE}/api/tournaments`, 15_000, { headers: { cookie } })) as { status: number }).toMatchObject({ status: 401 });
  // A personal API token from another device.
  expect(await fetchWithin(`${LAN_BASE}/api/tournaments`, 15_000, { headers: { Authorization: "Bearer opk_0123456789abcdef" } })).toMatchObject({ status: 403 });
  // DNS rebinding: a name that is not this machine.
  const rebound = await getWithHost(LAN_BASE, "/api/health", `attacker.example:${WIN ? 10000 + LAN_PORT : LAN_PORT}`);
  expect(rebound.status).toBe(403);
  expect(rebound.body).toContain("FOREIGN_HOST");
  // CSRF: another site's page posting to the binary.
  const csrf = await fetchWithin(`${LAN_BASE}/api/public/tournaments/x/portal/slip`, 15_000, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://192.168.1.77:8080" },
    body: JSON.stringify({ code: "ABCD-EFGH" }),
  });
  expect(csrf).toMatchObject({ status: 403 });
  expect("text" in csrf ? csrf.text : "").toContain("CROSS_ORIGIN_REQUEST");
});

test("a phone on the LAN: kiosk, slip sign-in by QR link, result submit; arbiter routes refuse", async () => {
  const slug = `lan-${Date.now().toString(36)}`;
  const t = await owner.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).withResultEntryMode("DIRECT_SUBMIT").build());
  await owner.addPlayersBulk(t.id, generatePlayers(4));
  const round = await owner.generateRound(t.id);
  const pairing = round.pairings!.find((p) => p.blackPlayerId)!;
  const issued = await owner.rawRequest("POST", `/api/tournaments/${t.id}/walkin-slips`, { only: "all" });
  expect(issued.status).toBe(200);
  const body = issued.body as { link: { reachable: boolean }; slips: { playerId: string; code: string; accessUrl: string }[] };
  expect(body.link.reachable).toBe(true);
  const slip = body.slips.find((s) => s.playerId === pairing.whitePlayerId)!;
  // The QR target is the LAN address, never loopback / openpairing.org.
  const target = new URL(slip.accessUrl);
  expect(target.hostname).not.toMatch(/^(127\.|localhost$)/);
  expect(target.hostname).not.toContain("openpairing.org");
  if (!WIN) expect(target.host).toBe(`${linuxAddress}:${LAN_PORT}`);
  measurements[`${WIN ? "win-x64" : "linux-x64"}.lan.slipUrlHost`] = target.host;

  const browser = await chromium.launch();
  try {
    const phone = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await phone.newPage();
    // Kiosk (spectators' screen).
    const kiosk = await page.goto(`${LAN_BASE}/public/kiosk/${slug}`);
    expect(kiosk?.status()).toBe(200);
    // The scanned QR link (rewritten to where this test reaches the binary).
    await page.goto(`${LAN_BASE}${target.pathname}${target.hash}`);
    await expect(page).toHaveURL(new RegExp(`/public/tournaments/${slug}/portal$`), { timeout: 60_000 });
    expect(page.url()).not.toContain(slip.code);
    await expect(page.getByTestId("portal-slip-sign-out")).toBeVisible();
    // The result, posted by the page itself (same origin, the slip cookie).
    const submit = await page.evaluate(
      async ([s, p, w]) => {
        const r = await fetch(`/api/public/tournaments/${s}/results`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pairingId: p, claimedResult: "WHITE_WIN", playerId: w }) });
        return r.status;
      },
      [slug, pairing.id, pairing.whitePlayerId] as const,
    );
    expect(submit).toBe(201);
    expect((await owner.getRound(t.id, 1)).pairings!.find((p) => p.id === pairing.id)!.result).toBe("WHITE_WIN");
    // Arbiter side from the phone: refused.
    expect((await page.request.get(`${LAN_BASE}/api/tournaments/${t.id}`)).status()).toBe(401);
    const dash = await page.goto(`${LAN_BASE}/tournaments/${t.id}`);
    expect(page.url()).toContain("/login");
    expect(dash?.status()).toBeLessThan(500);
    // No service worker on plain http (insecure context); the pages work without it. Linux only: on
    // Windows this "phone" reaches the guest through the host's 127.0.0.1 forward — a secure context.
    if (!WIN) {
      expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
      expect(await page.evaluate(() => "serviceWorker" in navigator)).toBe(false);
    }
    await phone.close();
  } finally {
    await browser.close();
  }
});

test("arbiter sign-in from the LAN: only while the owner allows it; an admin-tier account never", async () => {
  const email = `lan-arbiter-${Date.now().toString(36)}@example.test`;
  const created = await owner.rawRequest("POST", "/api/admin/users", { email, name: "Second Arbiter", role: "ARBITER" });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const password = (created.body as { tempPassword: string }).tempPassword;
  // Default: off.
  expect((await passwordSignIn(LAN_BASE, email, password)).user).toBeNull();
  // From this computer the same account signs in.
  expect((await passwordSignIn(running.baseUrl, email, password)).user?.role).toBe("ARBITER");
  // The owner switches it on.
  expect((await owner.rawRequest("PUT", "/api/offline/local/lan", { arbiterSignIn: true })).status).toBe(200);
  expect((await passwordSignIn(LAN_BASE, email, password)).user?.role).toBe("ARBITER");
  // An admin-tier account from the LAN: never (made here, its password known).
  const admin = await owner.rawRequest("POST", "/api/admin/users", { email: `lan-admin-${Date.now().toString(36)}@example.test`, name: "Admin", role: "ADMIN" });
  if (admin.status === 201) {
    const a = admin.body as { user: { email: string }; tempPassword: string };
    expect((await passwordSignIn(LAN_BASE, a.user.email, a.tempPassword)).user).toBeNull();
  } else {
    measurements[`${target}.lan.adminCreate`] = admin.status; // ADMIN may not create admins: the role rule covers it (unit test)
  }
  expect((await owner.rawRequest("PUT", "/api/offline/local/lan", { arbiterSignIn: false })).status).toBe(200);
  expect((await passwordSignIn(LAN_BASE, email, password)).user).toBeNull();
});
