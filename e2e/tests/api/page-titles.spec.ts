import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";

/**
 * Extract the contents of the FIRST `<title>...</title>` element in raw HTML.
 * The dynamic Next.js page may emit a meta-only block before the body, but
 * the `<title>` element is rendered into <head> in document order, so a
 * single regex on the response text is sufficient. Returns the trimmed
 * inner text, decoded for the few entities Next.js actually emits.
 */
function extractTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) throw new Error("no <title> element in response");
  return m[1]!
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&mdash;/g, "—")
    .replace(/&middot;/g, "·")
    .trim();
}

test.describe("Page titles", () => {
  test("landing page falls back to brand default", async ({ request }) => {
    const res = await request.get("/", { headers: { Cookie: "NEXT_LOCALE=en" } });
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe("OpenPairing");
  });

  test("login page (EN) reads 'Sign in — OpenPairing'", async ({ request }) => {
    const res = await request.get("/login", { headers: { Cookie: "NEXT_LOCALE=en" } });
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe("Sign in — OpenPairing");
  });

  test("login page (DE) reads 'Anmelden — OpenPairing'", async ({ request }) => {
    const res = await request.get("/login", { headers: { Cookie: "NEXT_LOCALE=de" } });
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe("Anmelden — OpenPairing");
  });

  test("public tournament overview shows tournament name + brand", async ({ driver, request }) => {
    const name = `Title Test Tournament ${Date.now()}`;
    const t = await driver.createTournament(
      new TournamentBuilder()
        .withName(name)
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build(),
    );
    const slug = (t as unknown as { publicSlug: string }).publicSlug;

    const res = await request.get(`/public/tournaments/${slug}`, {
      headers: { Cookie: "NEXT_LOCALE=en" },
    });
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe(`${name} — OpenPairing`);
  });

  test("public pairings includes page name + round qualifier", async ({ driver, request }) => {
    const name = `Pairings Title ${Date.now()}`;
    const t = await driver.createTournament(
      new TournamentBuilder()
        .withName(name)
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build(),
    );
    const slug = (t as unknown as { publicSlug: string }).publicSlug;

    const res = await request.get(
      `/public/tournaments/${slug}/pairings?round=2`,
      { headers: { Cookie: "NEXT_LOCALE=en" } },
    );
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe(
      `Pairings · Round 2 — ${name} — OpenPairing`,
    );
  });

  test("public players page localized in German", async ({ driver, request }) => {
    const name = `Spieler Titel ${Date.now()}`;
    const t = await driver.createTournament(
      new TournamentBuilder()
        .withName(name)
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build(),
    );
    const slug = (t as unknown as { publicSlug: string }).publicSlug;

    const res = await request.get(`/public/tournaments/${slug}/players`, {
      headers: { Cookie: "NEXT_LOCALE=de" },
    });
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe(
      `Spieler — ${name} — OpenPairing`,
    );
  });

  test("dashboard tournament overview (authed) shows tournament name", async ({ driver, request }) => {
    const name = `Dashboard Title ${Date.now()}`;
    const t = await driver.createTournament(
      new TournamentBuilder()
        .withName(name)
        .swiss()
        .withRounds(3)
        .build(),
    );

    // Reuse the driver's auth cookies to hit the dashboard page directly.
    const cookieHeader = (driver as unknown as {
      headers: () => Record<string, string>;
    }).headers().cookie ?? "";
    const res = await request.get(`/tournaments/${t.id}`, {
      headers: { Cookie: `${cookieHeader}; NEXT_LOCALE=en` },
    });
    expect(res.status()).toBe(200);
    expect(extractTitle(await res.text())).toBe(`${name} — OpenPairing`);
  });
});
