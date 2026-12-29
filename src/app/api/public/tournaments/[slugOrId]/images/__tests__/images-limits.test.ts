/**
 * Abuse/size-limit layer for the portal image routes — the sibling
 * portal-routes.test.ts owns the happy path + PII serializer pins. Here:
 * rate-limit wiring (key + Retry-After), the declared- and actual-size
 * 413s, the non-file 400, and the service error mappings (gallery full,
 * unsupported format, oversized after decode).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const {
  resolvePublicTournamentForApi,
  getPortalEmail,
  createTournamentImage,
  consumeRateLimit,
  GalleryFullError,
  ImageProcessingError,
  tournamentImage,
  player,
} = vi.hoisted(() => {
  class GalleryFullError extends Error {}
  class ImageProcessingError extends Error {
    constructor(
      msg: string,
      public code: string,
    ) {
      super(msg);
    }
  }
  return {
    resolvePublicTournamentForApi: vi.fn(),
    getPortalEmail: vi.fn(),
    createTournamentImage: vi.fn(),
    consumeRateLimit: vi.fn(),
    GalleryFullError,
    ImageProcessingError,
    tournamentImage: { count: vi.fn(), findMany: vi.fn() },
    player: { findFirst: vi.fn() },
  };
});

vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) =>
    resolvePublicTournamentForApi(...a),
}));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...a: unknown[]) => getPortalEmail(...a),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a),
}));
vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({
  portalActor: () => ({ kind: "PORTAL_PLAYER", emailHash: "x" }),
}));
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: (...a: unknown[]) => createTournamentImage(...a),
  serializeImage: (img: { id: string }) => ({ id: img.id }),
  serializePublicImage: (img: { id: string }) => ({ id: img.id }),
  GalleryFullError,
}));
vi.mock("@/lib/storage/image", () => ({ ImageProcessingError }));
vi.mock("@/lib/db", () => ({ db: { tournamentImage, player } }));

import { POST } from "../route";
import { MAX_IMAGE_BYTES } from "@/lib/validations/tournament-image";

const ctx = { params: Promise.resolve({ slugOrId: "t1" }) };

function uploadReq(opts: { fileBytes?: number; contentLength?: string } = {}) {
  const form = new FormData();
  form.set(
    "file",
    new File([new Uint8Array(opts.fileBytes ?? 3)], "p.jpg", {
      type: "image/jpeg",
    }),
  );
  const headers: Record<string, string> = {};
  if (opts.contentLength) headers["content-length"] = opts.contentLength;
  return new Request("http://localhost/api/public/tournaments/t1/images", {
    method: "POST",
    body: form,
    headers,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resolvePublicTournamentForApi.mockResolvedValue({ id: "t1", heroImageUrl: null });
  getPortalEmail.mockResolvedValue("player@x.com");
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  tournamentImage.count.mockResolvedValue(0);
  player.findFirst.mockResolvedValue({ id: "p1" });
  createTournamentImage.mockResolvedValue({ id: "img1" });
});

describe("POST /images — abuse limits", () => {
  it("429s with Retry-After when the per-player upload limiter denies (no pending-count query)", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 42_000 });

    const res = await POST(uploadReq(), ctx);

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(tournamentImage.count).not.toHaveBeenCalled();
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  it("scopes the limiter key to tournament + portal email", async () => {
    await POST(uploadReq(), ctx);

    const [key] = consumeRateLimit.mock.calls[0] as [string];
    expect(key).toContain("t1");
    expect(key).toContain("player@x.com");
  });

  it("413s early on an oversized declared content-length without reading the body", async () => {
    const res = await POST(
      uploadReq({ contentLength: String(Math.ceil(MAX_IMAGE_BYTES * 1.5) + 1) }),
      ctx,
    );

    expect(res.status).toBe(413);
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  it("413s when the actual file exceeds MAX_IMAGE_BYTES", async () => {
    const res = await POST(uploadReq({ fileBytes: MAX_IMAGE_BYTES + 1 }), ctx);

    expect(res.status).toBe(413);
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  it("400s imageUploadEmpty when the form has no File under 'file'", async () => {
    const form = new FormData();
    form.set("file", "not-a-file");
    const res = await POST(
      new Request("http://localhost/api/public/tournaments/t1/images", {
        method: "POST",
        body: form,
      }),
      ctx,
    );

    expect(res.status).toBe(400);
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  it("409s galleryFull when the service reports the gallery cap", async () => {
    createTournamentImage.mockRejectedValue(new GalleryFullError("full"));

    const res = await POST(uploadReq(), ctx);

    expect(res.status).toBe(409);
  });

  it("415s for an unsupported format and 413s for a decode-time TOO_LARGE", async () => {
    createTournamentImage.mockRejectedValue(
      new ImageProcessingError("bad", "UNSUPPORTED"),
    );
    let res = await POST(uploadReq(), ctx);
    expect(res.status).toBe(415);

    createTournamentImage.mockRejectedValue(
      new ImageProcessingError("big", "TOO_LARGE"),
    );
    res = await POST(uploadReq(), ctx);
    expect(res.status).toBe(413);
  });

  it("uploads land PENDING even when no player row matches the portal email (provenance optional)", async () => {
    player.findFirst.mockResolvedValue(null);

    const res = await POST(uploadReq(), ctx);

    expect(res.status).toBe(201);
    expect(createTournamentImage).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "PENDING",
        uploadedByPlayerId: null,
        uploadedByEmail: "player@x.com",
      }),
    );
  });
});
