import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  // Mirror the real gate: OPERATIONS collaborators can't touch config.
  requireConfigPermission: vi.fn(async (perm: string) =>
    perm === "OPERATIONS"
      ? new Response(JSON.stringify({ error: "requiresFullAccess" }), { status: 403 })
      : null,
  ),
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));

vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({ userActor: () => ({ kind: "USER", userId: "u1" }) }));

const { createTournamentImage, GalleryFullError } = vi.hoisted(() => {
  class GalleryFullError extends Error {}
  return { createTournamentImage: vi.fn(), GalleryFullError };
});
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: (...a: unknown[]) => createTournamentImage(...a),
  serializeImage: (img: { id: string }) => ({ id: img.id }),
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

vi.mock("@/lib/db", () => ({
  db: { tournamentImage: { findMany: vi.fn(async () => []) } },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { POST, GET } from "../route";

const mockAccess = vi.mocked(requireTournamentAccess);

function grant(permission: "OWNER" | "FULL" | "OPERATIONS") {
  mockAccess.mockResolvedValue({
    session: { user: { id: "u1" } },
    tournament: { id: "t1", createdById: "u1" },
    permission,
  } as never);
}

function uploadReq(kind = "GALLERY") {
  const form = new FormData();
  form.set("file", new File([new Uint8Array([1, 2, 3])], "p.jpg", { type: "image/jpeg" }));
  form.set("kind", kind);
  return new Request("http://localhost/api/tournaments/t1/images", {
    method: "POST",
    body: form,
  });
}

const ctx = { params: Promise.resolve({ id: "t1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  createTournamentImage.mockResolvedValue({ id: "img1", kind: "GALLERY" });
});

describe("POST /api/tournaments/[id]/images", () => {
  test("blocks OPERATIONS-only collaborators (config gate)", async () => {
    grant("OPERATIONS");
    const res = (await POST(uploadReq(), ctx))!;
    expect(res.status).toBe(403);
    expect(createTournamentImage).not.toHaveBeenCalled();
  });

  test("FULL collaborator can upload (APPROVED)", async () => {
    grant("FULL");
    const res = (await POST(uploadReq(), ctx))!;
    expect(res.status).toBe(201);
    expect(createTournamentImage).toHaveBeenCalledWith(
      expect.objectContaining({ tournamentId: "t1", status: "APPROVED", kind: "GALLERY" }),
    );
  });

  test("maps a full gallery to 409", async () => {
    grant("OWNER");
    createTournamentImage.mockRejectedValueOnce(new GalleryFullError());
    const res = (await POST(uploadReq(), ctx))!;
    expect(res.status).toBe(409);
  });

  test("rejects a request with no file", async () => {
    grant("OWNER");
    const req = new Request("http://localhost/api/tournaments/t1/images", {
      method: "POST",
      body: new FormData(),
    });
    const res = (await POST(req, ctx))!;
    expect(res.status).toBe(400);
  });

  test("propagates the auth error", async () => {
    mockAccess.mockResolvedValue({
      error: new Response("no", { status: 401 }),
    } as never);
    const res = (await POST(uploadReq(), ctx))!;
    expect(res.status).toBe(401);
  });
});

describe("GET /api/tournaments/[id]/images", () => {
  test("returns the image list for an authorized user", async () => {
    grant("OPERATIONS"); // GET only needs access, not config
    const res = (await GET(new Request("http://localhost"), ctx))!;
    expect(res.status).toBe(200);
  });
});
