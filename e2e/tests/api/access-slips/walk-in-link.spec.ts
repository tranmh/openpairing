/**
 * The walk-in link's token exchange over HTTP (docs/plans/offline-single-
 * binary.md, findings 80 / 85), both profiles (`./e2e/run.sh` and
 * `--profile offline`). The browser flow: `tests/ui/access-slips/walk-in-link.spec.ts`.
 *
 * `…/portal/access?t=` (the page) forwards to
 * `GET /api/public/tournaments/[slugOrId]/portal/walk-in?t=`, which sets the
 * portal cookie and answers 303 to the clean portal URL; every failure is the
 * same 303 to the access page; `Referrer-Policy: no-referrer`; the token is
 * in no Location; rate-limited like the slip sign-in.
 */
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { BASE_URL } from "../../../helpers/online-play";
import { uniqueSlug } from "../../../helpers/unique-id";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

let ipSeq = 0;
/** A fresh client address per test (the exchange is rate-limited per address, like the slip sign-in). */
function nextIp(): string {
  ipSeq += 1;
  return `198.19.${(process.pid + ipSeq) % 250}.${(ipSeq * 7) % 250}`;
}

async function get(path: string, ip: string, cookie?: string) {
  const res = await fetch(`${BASE_URL}${path}`, { redirect: "manual", headers: { "x-forwarded-for": ip, ...(cookie ? { cookie } : {}) } });
  const setCookies = res.headers.getSetCookie();
  return { status: res.status, location: res.headers.get("location"), referrer: res.headers.get("referrer-policy"), setCookie: setCookies.join("\n"), cookieHeader: setCookies.map((c) => c.split(";")[0]).join("; "), headers: res.headers };
}

/** A Location as a path (Next may answer a page redirect absolute). */
function pathOf(location: string | null): string | null {
  if (!location) return null;
  const u = new URL(location, BASE_URL);
  return `${u.pathname}${u.search}`;
}

async function walkIns(driver: TournamentDriver, count = 3) {
  const slug = uniqueSlug("walkin-api");
  const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build());
  await driver.addPlayersBulk(t.id, generatePlayers(count));
  const r = await driver.rawRequest("POST", `/api/tournaments/${t.id}/walkin-slips`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const slips = (r.body as { slips: { playerId: string; walkInUrl: string }[] }).slips.map((s) => ({ ...s, token: new URL(s.walkInUrl).searchParams.get("t")! }));
  return { id: t.id, slug, slips };
}

test.describe("walk-in link (finding 85)", () => {
  test("the page forwards the token to the exchange; the exchange sets the cookie and redirects to the clean portal; once only", async ({ driver }) => {
    const t = await walkIns(driver);
    const [s] = t.slips;
    expect(new URL(s.walkInUrl).pathname).toBe(`/public/tournaments/${t.slug}/portal/access`);
    const ip = nextIp();

    const page = await get(`/public/tournaments/${t.slug}/portal/access?t=${s.token}`, ip);
    expect([303, 307, 308], `page answered ${page.status}`).toContain(page.status);
    const exchange = pathOf(page.location);
    expect(exchange).toBe(`/api/public/tournaments/${t.slug}/portal/walk-in?t=${s.token}`);
    expect(page.setCookie, "the page sets no cookie").not.toContain("__portal_");

    const ex = await get(exchange!, ip);
    expect(ex.status).toBe(303);
    expect(ex.location).toBe(`/public/tournaments/${t.slug}/portal`);
    expect(ex.referrer).toBe("no-referrer");
    expect(ex.headers.get("cache-control")).toContain("no-store");
    expect(ex.setCookie).toContain(`__portal_${t.id}=`);
    // The slip issued with the link: its session (re-issue / revoke end it).
    expect(ex.setCookie).toContain(`__portal_slip_${t.id}=`);
    expect(ex.setCookie.toLowerCase()).toContain("httponly");

    // The portal opens for exactly that player.
    const portal = await fetch(`${BASE_URL}/api/public/tournaments/${t.slug}/portal`, { headers: { cookie: ex.cookieHeader } });
    expect(portal.status).toBe(200);
    expect(JSON.stringify(await portal.json())).toContain(s.playerId);

    // Used up: the same answer as any invalid link.
    const again = await get(exchange!, ip);
    expect(again.status).toBe(303);
    expect(again.location).toBe(`/public/tournaments/${t.slug}/portal/access?walkIn=invalid`);
    expect(again.setCookie).not.toContain("__portal_");
  });

  test("one answer for unknown, malformed and another tournament's token; the other tournament's link is not used up", async ({ driver }) => {
    const a = await walkIns(driver, 2);
    const b = await walkIns(driver, 2);
    const ip = nextIp();
    const invalid = `/public/tournaments/${a.slug}/portal/access?walkIn=invalid`;
    for (const token of ["0".repeat(96), "nonsense", "", b.slips[0].token]) {
      const r = await get(`/api/public/tournaments/${a.slug}/portal/walk-in?t=${encodeURIComponent(token)}`, ip);
      expect(r.status, token).toBe(303);
      expect(r.location, token).toBe(invalid);
      expect(r.referrer).toBe("no-referrer");
      expect(r.setCookie).not.toContain("__portal_");
    }
    // B's link, opened under A's address, still works at B.
    const ok = await get(`/api/public/tournaments/${b.slug}/portal/walk-in?t=${b.slips[0].token}`, nextIp());
    expect(ok.location).toBe(`/public/tournaments/${b.slug}/portal`);
    expect(ok.setCookie).toContain(`__portal_${b.id}=`);
    // The access page explains (and keeps the slip form).
    const html = await (await fetch(`${BASE_URL}${invalid}`)).text();
    expect(html).toContain('data-testid="walk-in-invalid"');
    expect(html).toContain('id="slip-code"');
  });

  test("rate-limited like the slip sign-in: over the limit even a valid link is refused (and kept)", async ({ driver }) => {
    const t = await walkIns(driver, 2);
    const ip = nextIp();
    let limited = null as Awaited<ReturnType<typeof get>> | null;
    for (let i = 0; i < 40 && !limited; i += 1) {
      const r = await get(`/api/public/tournaments/${t.slug}/portal/walk-in?t=${"f".repeat(96)}`, ip);
      if (r.location?.endsWith("walkIn=limited")) limited = r;
      else expect(r.location).toContain("walkIn=invalid");
    }
    expect(limited, "the limit is reached").not.toBeNull();
    expect(Number(limited!.headers.get("retry-after"))).toBeGreaterThan(0);
    const valid = await get(`/api/public/tournaments/${t.slug}/portal/walk-in?t=${t.slips[0].token}`, ip);
    expect(valid.location).toBe(`/public/tournaments/${t.slug}/portal/access?walkIn=limited`);
    // Another address: the same link still signs in (it was not used up).
    const other = await get(`/api/public/tournaments/${t.slug}/portal/walk-in?t=${t.slips[0].token}`, nextIp());
    expect(other.location).toBe(`/public/tournaments/${t.slug}/portal`);
  });
});
