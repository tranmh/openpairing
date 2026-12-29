/**
 * Upload-limit edges of POST /api/tournaments/[id]/images: the declared
 * content-length pre-check, the exact MAX_IMAGE_BYTES boundary, the
 * rate-limit 429 (with Retry-After), and the ImageProcessingError → 413/415
 * mapping. The sibling arbiter-routes suite covers auth/gallery-full/no-file.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));

const consumeRateLimit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a),
}));

vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({ userActor: () => ({ kind: "USER", userId: "u1" }) }));

const { createTournamentImage, GalleryFullError, ImageProcessingError } = vi.hoisted(() => {
  class GalleryFullError extends Error {}
  class ImageProcessingError extends Error {
    constructor(msg: string, public code: string) {
      super(msg);
    }
  }
  return { createTournamentImage: vi.fn(), GalleryFullError, ImageProcessingError };
});
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: (...a: unknown[]) => createTournamentImage(...a),
  serializeImage: (img: { id: string }) => ({ id: img.id }),
  GalleryFullError,
}));
vi.mock("@/lib/storage/image", () => ({ ImageProcessingError }));

vi.mock("@/lib/db", () => ({
  db: { tournamentImage: { findMany: vi.fn(async () => []) } },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { MAX_IMAGE_BYTES } from "@/lib/validations/tournament-image";
import { POST } from "../route";

const mockAccess = vi.mocked(requireTournamentAccess);
const ctx = { params: Promise.resolve({ id: "t1" }) };

function uploadReq(fileBytes: number, kind = "GALLERY") {
  const form = new FormData();
  form.set(
    "file",
    new File([new Uint8Array(fileBytes)], "p.jpg", { type: "image/jpeg" })
  );
  form.set("kind", kind);
  return new Request("http://localhost/api/tournaments/t1/images", {
    method: "POST",
    body: form,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAccess.mockResolvedValue({
    session: { user: { id: "u1" } },
    tournament: { id: "t1", createdById: "u1" },
    permission: "OWNER",
  } as never);
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  createTournamentImage.mockResolvedValue({ id: "img1", kind: "GALLERY" });
});

describe("POST images — size limits", () => {
  test("declared content-length beyond 1.5×MAX short-circuits to 413 BEFORE reading the form", async () => {
    const req = {
      url: "http://localhost/api/tournaments/t1/images",
      headers: {
        get: (k: string) =>
          k.toLowerCase() === "content-length"
            ? String(Math.ceil(MAX_IMAGE_BYTES * 1.5) + 1)
            : null,
      },
      formData: vi.fn(() => Promise.reject(new Error("form must not be read"))),
    } as unknown as Request;
    const res = (await POST(req, ctx)) as Response;
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "imageTooLarge" });
  });

  test("a file of exactly MAX_IMAGE_BYTES passes the size gate (cap is strict >)", async () => {
    const res = (await POST(uploadReq(MAX_IMAGE_BYTES), ctx)) as Response;
    expect(res.status).toBe(201);
    expect(createTournamentImage).toHaveBeenCalledTimes(1);
  });

  test("MAX_IMAGE_BYTES + 1 → 413 imageTooLarge, image service never called", async () => {
    const res = (await POST(uploadReq(MAX_IMAGE_BYTES + 1), ctx)) as Response;
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "imageTooLarge" });
    expect(createTournamentImage).not.toHaveBeenCalled();
  });
});

describe("POST images — rate limiting", () => {
  test("exhausted rate limit → 429 with a Retry-After header in seconds (ceiled)", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, retryAfterMs: 30500 });
    const res = (await POST(uploadReq(10), ctx)) as Response;
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("31");
    expect(await res.json()).toEqual({ error: "tooManyRequests" });
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  test("the limiter key is derived from the client IP (x-forwarded-for first hop)", async () => {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(4)], "p.jpg", { type: "image/jpeg" }));
    form.set("kind", "GALLERY");
    const req = new Request("http://localhost/api/tournaments/t1/images", {
      method: "POST",
      body: form,
      headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
    });
    await POST(req, ctx);
    expect(consumeRateLimit).toHaveBeenCalledWith(
      "image-upload:203.0.113.9",
      30,
      60_000
    );
  });
});

describe("POST images — processing-error mapping", () => {
  test("ImageProcessingError UNSUPPORTED → 415 imageUnsupported", async () => {
    createTournamentImage.mockRejectedValue(
      new ImageProcessingError("bad type", "UNSUPPORTED")
    );
    const res = (await POST(uploadReq(10), ctx)) as Response;
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: "imageUnsupported" });
  });

  test("ImageProcessingError TOO_LARGE (post-decode) → 413 imageTooLarge", async () => {
    createTournamentImage.mockRejectedValue(
      new ImageProcessingError("too big decoded", "TOO_LARGE")
    );
    const res = (await POST(uploadReq(10), ctx)) as Response;
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "imageTooLarge" });
  });

  test("invalid kind → 400 validationFailed with details", async () => {
    const res = (await POST(uploadReq(10, "POSTER"), ctx)) as Response;
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("validationFailed");
    expect(body.details).toBeDefined();
    expect(createTournamentImage).not.toHaveBeenCalled();
  });
});
