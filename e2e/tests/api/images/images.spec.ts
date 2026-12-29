import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import sharp from "sharp";

/**
 * Snapshot the active driver's auth cookies as a single header string —
 * multipart uploads can't reuse driver.headers() (it sets a JSON
 * Content-Type that clobbers the multipart boundary). Mirrors the helper in
 * tournament-description.spec.ts.
 */
async function getCookieHeader(driver: unknown): Promise<string> {
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") return await maybeUi.cookieHeader();
  const maybeApi = driver as { headers: () => Record<string, string> };
  return maybeApi.headers().cookie ?? "";
}

function jpeg(w = 640, h = 480): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 40, g: 90, b: 160 } } })
    .jpeg()
    .toBuffer();
}

test.describe("Tournament images API", () => {
  test("arbiter uploads banner + gallery; public sees them; file route serves WebP", async ({
    driver,
    request,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const cookie = await getCookieHeader(driver);
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = cookie;
    const buf = await jpeg();

    const banner = await request.post(`/api/tournaments/${t.id}/images`, {
      multipart: { file: { name: "b.jpg", mimeType: "image/jpeg", buffer: buf }, kind: "BANNER" },
      headers,
    });
    expect(banner.status()).toBe(201);

    const gallery = await request.post(`/api/tournaments/${t.id}/images`, {
      multipart: { file: { name: "g.jpg", mimeType: "image/jpeg", buffer: buf }, kind: "GALLERY", caption: "Round 1" },
      headers,
    });
    expect(gallery.status()).toBe(201);
    const galleryImg = (await gallery.json()).image as { id: string; fullUrl: string };

    // Public listing reflects the approved banner + gallery.
    const pub = await request.get(`/api/public/tournaments/${t.id}/images`);
    expect(pub.status()).toBe(200);
    const body = (await pub.json()) as {
      banner: { id: string } | null;
      gallery: { id: string; caption: string | null }[];
    };
    expect(body.banner).not.toBeNull();
    expect(body.gallery).toHaveLength(1);
    expect(body.gallery[0].caption).toBe("Round 1");

    // File route serves the processed WebP, publicly (approved → no auth).
    const file = await request.get(galleryImg.fullUrl);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toBe("image/webp");
    expect(file.headers()["cache-control"]).toContain("immutable");

    const thumb = await request.get(galleryImg.fullUrl.replace("variant=full", "variant=thumb"));
    expect(thumb.status()).toBe(200);
  });

  test("rejects a non-image upload", async ({ driver, request }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const cookie = await getCookieHeader(driver);
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = cookie;

    const res = await request.post(`/api/tournaments/${t.id}/images`, {
      multipart: {
        file: { name: "evil.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 not an image") },
        kind: "GALLERY",
      },
      headers,
    });
    expect(res.status()).toBe(415);
  });

  test("anonymous upload is rejected", async ({ request }) => {
    // No cookie → unauthorized/forbidden, never 201.
    const res = await request.post(`/api/tournaments/does-not-matter/images`, {
      multipart: { file: { name: "g.jpg", mimeType: "image/jpeg", buffer: await jpeg(8, 8) }, kind: "GALLERY" },
    });
    expect([401, 403, 404]).toContain(res.status());
  });
});
