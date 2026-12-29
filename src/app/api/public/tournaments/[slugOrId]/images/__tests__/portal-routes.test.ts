import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const { resolvePublicTournamentForApi, getPortalEmail, createTournamentImage, GalleryFullError, tournamentImage, player } =
  vi.hoisted(() => {
    class GalleryFullError extends Error {}
    return {
      resolvePublicTournamentForApi: vi.fn(),
      getPortalEmail: vi.fn(),
      createTournamentImage: vi.fn(),
      GalleryFullError,
      tournamentImage: { count: vi.fn(), findMany: vi.fn() },
      player: { findFirst: vi.fn() },
    };
  });

vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) => resolvePublicTournamentForApi(...a),
}));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: (...a: unknown[]) => getPortalEmail(...a) }));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({ portalActor: () => ({ kind: "PORTAL_PLAYER", emailHash: "x" }) }));
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: (...a: unknown[]) => createTournamentImage(...a),
  serializeImage: (img: { id: string }) => ({ id: img.id }),
  // Mirrors the real serializePublicImage contract: never emits uploadedByEmail.
  serializePublicImage: (img: { id: string; kind: string; status: string; caption: string | null }) => ({
    id: img.id,
    kind: img.kind,
    status: img.status,
    caption: img.caption,
  }),
  GalleryFullError,
}));
vi.mock("@/lib/storage/image", () => {
  class ImageProcessingError extends Error {
    constructor(msg: string, public code: string) {
      super(msg);
    }
  }
  return { ImageProcessingError };
});
vi.mock("@/lib/db", () => ({ db: { tournamentImage, player } }));

import { POST, GET } from "../route";

function uploadReq() {
  const form = new FormData();
  form.set("file", new File([new Uint8Array([1, 2, 3])], "p.jpg", { type: "image/jpeg" }));
  return new Request("http://localhost/api/public/tournaments/t1/images", {
    method: "POST",
    body: form,
  });
}
const ctx = { params: Promise.resolve({ slugOrId: "t1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  resolvePublicTournamentForApi.mockResolvedValue({ id: "t1", heroImageUrl: null });
  getPortalEmail.mockResolvedValue("player@x.com");
  tournamentImage.count.mockResolvedValue(0);
  tournamentImage.findMany.mockResolvedValue([]);
  player.findFirst.mockResolvedValue({ id: "p1" });
  createTournamentImage.mockResolvedValue({ id: "img1" });
});

describe("POST portal image upload", () => {
  test("401 when no portal session", async () => {
    getPortalEmail.mockResolvedValue(null);
    const res = await POST(uploadReq(), ctx);
    expect(res.status).toBe(401);
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  test("creates a PENDING gallery image linked to the player", async () => {
    const res = await POST(uploadReq(), ctx);
    expect(res.status).toBe(201);
    expect(createTournamentImage).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "PENDING",
        kind: "GALLERY",
        uploadedByEmail: "player@x.com",
        uploadedByPlayerId: "p1",
      }),
    );
  });

  test("links the player whose stored email differs only in case", async () => {
    await POST(uploadReq(), ctx);
    expect(player.findFirst.mock.calls[0][0].where.email).toEqual({ equals: "player@x.com", mode: "insensitive" });
  });

  test("409 when the per-player pending cap is reached", async () => {
    tournamentImage.count.mockResolvedValue(5);
    const res = await POST(uploadReq(), ctx);
    expect(res.status).toBe(409);
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  test("404 for an unknown tournament", async () => {
    resolvePublicTournamentForApi.mockResolvedValue(null);
    const res = await POST(uploadReq(), ctx);
    expect(res.status).toBe(404);
  });
});

describe("GET public image list", () => {
  test("returns banner + gallery split and falls back to heroImageUrl", async () => {
    resolvePublicTournamentForApi.mockResolvedValue({ id: "t1", heroImageUrl: "https://x/y.jpg" });
    tournamentImage.findMany.mockResolvedValue([
      { id: "g1", kind: "GALLERY", status: "APPROVED", tournamentId: "t1", sortOrder: 0, width: 1, height: 1, sizeBytes: 1, caption: null, createdAt: new Date(), uploadedByEmail: null },
    ]);
    const res = await GET(new Request("http://localhost"), ctx);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.banner).toBeNull();
    expect(body.heroImageUrl).toBe("https://x/y.jpg");
    expect(body.gallery).toHaveLength(1);
  });

  test("prefers an uploaded banner over heroImageUrl", async () => {
    resolvePublicTournamentForApi.mockResolvedValue({ id: "t1", heroImageUrl: "https://x/y.jpg" });
    tournamentImage.findMany.mockResolvedValue([
      { id: "b1", kind: "BANNER", status: "APPROVED", tournamentId: "t1", sortOrder: 0, width: 1, height: 1, sizeBytes: 1, caption: null, createdAt: new Date(), uploadedByEmail: null },
    ]);
    const res = await GET(new Request("http://localhost"), ctx);
    const body = await res.json();
    expect(body.banner).not.toBeNull();
    expect(body.heroImageUrl).toBeNull();
  });

  test("never leaks uploadedByEmail for an approved banner or gallery image", async () => {
    resolvePublicTournamentForApi.mockResolvedValue({ id: "t1", heroImageUrl: null });
    tournamentImage.findMany.mockResolvedValue([
      {
        id: "b1",
        kind: "BANNER",
        status: "APPROVED",
        tournamentId: "t1",
        sortOrder: 0,
        width: 1,
        height: 1,
        sizeBytes: 1,
        caption: null,
        createdAt: new Date(),
        uploadedByEmail: "arbiter@example.com",
      },
      {
        id: "g1",
        kind: "GALLERY",
        status: "APPROVED",
        tournamentId: "t1",
        sortOrder: 0,
        width: 1,
        height: 1,
        sizeBytes: 1,
        caption: "hi",
        createdAt: new Date(),
        uploadedByEmail: "player@example.com",
      },
    ]);
    const res = await GET(new Request("http://localhost"), ctx);
    const body = await res.json();

    expect(body.banner).not.toHaveProperty("uploadedByEmail");
    expect(body.gallery[0]).not.toHaveProperty("uploadedByEmail");
    expect(JSON.stringify(body)).not.toContain("arbiter@example.com");
    expect(JSON.stringify(body)).not.toContain("player@example.com");
    // Public-needed fields must survive.
    expect(body.gallery[0]).toMatchObject({ id: "g1", kind: "GALLERY", caption: "hi" });
  });
});
