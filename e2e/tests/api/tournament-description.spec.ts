import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Snapshot the active driver's auth cookies as a single header string.
 * Multipart uploads can't reuse driver.headers() directly (it sets
 * Content-Type: application/json which clobbers the multipart boundary)
 * AND the API and UI drivers differ in where they keep cookies (the API
 * driver stuffs them into headers().cookie, the UI driver puts them on
 * the BrowserContext — they're HttpOnly so document.cookie won't see
 * them). This helper papers over both shapes.
 */
async function getCookieHeader(driver: unknown): Promise<string> {
  // UI driver exposes a public cookieHeader() async method.
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") {
    return await maybeUi.cookieHeader();
  }
  // API driver: read its private cookie string via headers().
  const maybeApi = driver as { headers: () => Record<string, string> };
  return maybeApi.headers().cookie ?? "";
}

/**
 * Strip null values + Prisma-relation fields from a GET response so the
 * body matches the Zod `tournamentFormSchema` used by PUT. GET returns
 * nullable enum fields (koBracketFormat, koSeedingMethod, etc) as literal
 * `null`, but `.enum().optional()` rejects null — it accepts only
 * undefined or a valid enum value. Without this filter the PUT returns
 * 400 "Validierung fehlgeschlagen".
 */
function toFormPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === null) continue;
    if (k === "players" || k === "teams" || k === "roundsList" ||
        k === "tiebreakConfigs" || k === "createdBy" || k === "id" ||
        k === "createdAt" || k === "updatedAt" || k === "status") continue;
    out[k] = v;
  }
  return out;
}

const FIXTURES = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "src",
  "lib",
  "description",
  "__fixtures__",
);

test.describe("Tournament description API", () => {
  test("PUT persists per-locale description and the public read mirrors it", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );

    const full = (await driver.rawRequest("GET", `/api/tournaments/${t.id}`))
      .body as Record<string, unknown>;

    const updateBody = {
      ...toFormPayload(full),
      descriptionDe: "<h2>Willkommen</h2><p>Spaß für alle.</p>",
      descriptionEn: "<h2>Welcome</h2><p>Fun for all.</p>",
    };
    const put = await driver.rawRequest(
      "PUT",
      `/api/tournaments/${t.id}`,
      updateBody,
    );
    expect(put.status).toBe(200);

    const refreshed = (
      await driver.rawRequest("GET", `/api/tournaments/${t.id}`)
    ).body as { descriptionDe: string; descriptionEn: string };
    expect(refreshed.descriptionDe).toContain("Willkommen");
    expect(refreshed.descriptionEn).toContain("Welcome");
  });

  test("PUT sanitizes script tags out of description on save", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const full = (await driver.rawRequest("GET", `/api/tournaments/${t.id}`))
      .body as Record<string, unknown>;

    const malicious = '<p>before</p><script>alert("xss")</script><p>after</p>';
    const put = await driver.rawRequest("PUT", `/api/tournaments/${t.id}`, {
      ...toFormPayload(full),
      descriptionDe: malicious,
      descriptionEn: malicious,
    });
    expect(put.status).toBe(200);

    const refreshed = (
      await driver.rawRequest("GET", `/api/tournaments/${t.id}`)
    ).body as { descriptionDe: string };
    expect(refreshed.descriptionDe).not.toContain("script");
    expect(refreshed.descriptionDe).not.toContain("alert");
    expect(refreshed.descriptionDe).toContain("before");
    expect(refreshed.descriptionDe).toContain("after");
  });

  for (const ext of [".docx", ".odt", ".pdf", ".rtf"] as const) {
    test(`upload converts ${ext} to sanitized HTML`, async ({
      driver,
      request,
    }) => {
      const t = await driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
      );

      const buf = readFileSync(path.join(FIXTURES, `sample${ext}`));
      // The original test borrowed the cookie string from ApiDriver via
      // `.headers()`, which returns `{ "Content-Type": "application/json",
      // cookie: ... }`. That works in API mode but breaks multipart uploads
      // because the explicit Content-Type clobbers Playwright's auto-set
      // multipart boundary header. In UI mode the driver's headers() has
      // no cookie field (cookies live on the browser context). Pull the
      // cookies from whichever driver shape this run is using.
      const cookieHeader = await getCookieHeader(driver);
      const headers: Record<string, string> = {};
      if (cookieHeader) headers.cookie = cookieHeader;
      const res = await request.post(
        `/api/tournaments/${t.id}/description/upload`,
        {
          multipart: {
            file: { name: `sample${ext}`, mimeType: "application/octet-stream", buffer: buf },
          },
          headers,
        },
      );
      expect(res.status()).toBe(200);
      const body = (await res.json()) as { html: string };
      expect(body.html).toContain("Bayerische Meisterschaft 2026");
      expect(body.html).not.toMatch(/<script/i);
      expect(body.html).not.toMatch(/<img/i);
    });
  }

  test("upload rejects unsupported file extension", async ({ driver, request }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const cookieHeader = await getCookieHeader(driver);
    const cookies: Record<string, string> = {};
    if (cookieHeader) cookies.cookie = cookieHeader;
    const res = await request.post(
      `/api/tournaments/${t.id}/description/upload`,
      {
        multipart: {
          file: { name: "evil.exe", mimeType: "application/octet-stream", buffer: Buffer.from("\x00") },
        },
        headers: cookies,
      },
    );
    expect(res.status()).toBe(415);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("UNSUPPORTED_FORMAT");
  });

  test("upload rejects legacy .doc with helpful code", async ({ driver, request }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const cookieHeader = await getCookieHeader(driver);
    const cookies: Record<string, string> = {};
    if (cookieHeader) cookies.cookie = cookieHeader;
    const res = await request.post(
      `/api/tournaments/${t.id}/description/upload`,
      {
        multipart: {
          file: { name: "old.doc", mimeType: "application/msword", buffer: Buffer.from("\xd0\xcf\x11\xe0") },
        },
        headers: cookies,
      },
    );
    expect(res.status()).toBe(415);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("UNSUPPORTED_FORMAT");
  });
});
