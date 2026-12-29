import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const requireTournamentAccess = vi.fn();
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: (...a: unknown[]) => requireTournamentAccess(...a),
}));

const storageGet = vi.fn();
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ get: storageGet }) }));

const findFirst = vi.fn();
vi.mock("@/lib/db", () => ({ db: { tournamentImage: { findFirst: (...a: unknown[]) => findFirst(...a) } } }));

import { GET } from "../route";

const ctx = { params: Promise.resolve({ id: "t1", imageId: "img1" }) };
const req = (variant = "full") =>
  new Request(`http://localhost/api/tournaments/t1/images/img1/file?variant=${variant}`);

beforeEach(() => {
  vi.clearAllMocks();
  storageGet.mockResolvedValue({ body: Buffer.from([1, 2, 3]), contentType: "image/webp" });
});

describe("GET image file", () => {
  test("serves an APPROVED image publicly with an immutable cache header", async () => {
    findFirst.mockResolvedValue({ status: "APPROVED", storageKey: "k/full.webp", thumbKey: "k/thumb.webp", tournamentId: "t1" });
    const res = (await GET(req(), ctx))!;
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("immutable");
    expect(requireTournamentAccess).not.toHaveBeenCalled();
  });

  test("requires management access for a PENDING image", async () => {
    findFirst.mockResolvedValue({ status: "PENDING", storageKey: "k/full.webp", thumbKey: "k/thumb.webp", tournamentId: "t1" });
    requireTournamentAccess.mockResolvedValue({ error: new Response("no", { status: 403 }) });
    const res = (await GET(req(), ctx))!;
    expect(res.status).toBe(403);
    expect(storageGet).not.toHaveBeenCalled();
  });

  test("serves a PENDING image to an authorized manager (no-store)", async () => {
    findFirst.mockResolvedValue({ status: "PENDING", storageKey: "k/full.webp", thumbKey: "k/thumb.webp", tournamentId: "t1" });
    requireTournamentAccess.mockResolvedValue({ session: {}, permission: "OWNER" });
    const res = (await GET(req(), ctx))!;
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  test("404 when the image row is missing", async () => {
    findFirst.mockResolvedValue(null);
    const res = (await GET(req(), ctx))!;
    expect(res.status).toBe(404);
  });

  test("400 for an invalid variant", async () => {
    findFirst.mockResolvedValue({ status: "APPROVED", storageKey: "k", thumbKey: "k", tournamentId: "t1" });
    const res = (await GET(req("huge"), ctx))!;
    expect(res.status).toBe(400);
  });

  test("serves the thumb variant when requested", async () => {
    findFirst.mockResolvedValue({ status: "APPROVED", storageKey: "k/full.webp", thumbKey: "k/thumb.webp", tournamentId: "t1" });
    await GET(req("thumb"), ctx);
    expect(storageGet).toHaveBeenCalledWith("k/thumb.webp");
  });
});
