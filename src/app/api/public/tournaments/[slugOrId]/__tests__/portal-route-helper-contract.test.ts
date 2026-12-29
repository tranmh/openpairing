/**
 * Public tournament portal routes (sweep batch B6c) — route-helper contract
 * (docs/plans/api-route-helpers-sweep-guide.md).
 *
 * Every unexpected failure now answers its JSON 500 through the
 * admin-alerting errorResponse (audit, check-in, check-in/qr, check-in/qr-scan,
 * highlights/[highlightId], images, kiosk/submit-result, magic-link; the
 * highlight PATCH had no try/catch and fell through to Next's default 500).
 * The images POST caption validation answers `details` as the Zod issues
 * array (was `flatten()`). The catch-all-400 routes keep answering 400
 * invalidRequest without an alert.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const m = vi.hoisted(() => ({
  resolve: vi.fn(),
  getPortalEmail: vi.fn(),
  getPortalPlayerId: vi.fn(),
  listAuditEvents: vi.fn(),
  generateQRCodeSVG: vi.fn(),
  verifyCheckInSignature: vi.fn(),
  createTournamentImage: vi.fn(),
  createMagicLinkToken: vi.fn(),
  sendEmail: vi.fn(),
  db: {
    player: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    checkIn: { findUnique: vi.fn(), create: vi.fn(), upsert: vi.fn() },
    highlight: { findUnique: vi.fn(), update: vi.fn() },
    tournamentImage: { count: vi.fn(), findMany: vi.fn() },
    pairing: { findUnique: vi.fn() },
    resultSubmission: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/db", () => ({ db: m.db }));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) => m.resolve(...a),
}));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...a: unknown[]) => m.getPortalEmail(...a),
  getPortalPlayerId: (...a: unknown[]) => m.getPortalPlayerId(...a),
}));
vi.mock("@/lib/audit/query", () => ({
  listAuditEvents: (...a: unknown[]) => m.listAuditEvents(...a),
  parseAuditQuery: () => ({}),
  encodeCursor: () => null,
}));
vi.mock("@/lib/qr", () => ({
  generateCheckInUrl: () => "http://localhost/check-in",
  generateQRCodeSVG: (...a: unknown[]) => m.generateQRCodeSVG(...a),
  verifyCheckInSignature: (...a: unknown[]) => m.verifyCheckInSignature(...a),
}));
vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: () => "http://localhost:3000",
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));
vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({
  portalActor: () => ({ kind: "PORTAL_PLAYER", emailHash: "x" }),
}));
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: (...a: unknown[]) => m.createTournamentImage(...a),
  serializeImage: (img: { id: string }) => ({ id: img.id }),
  serializePublicImage: (img: { id: string }) => ({ id: img.id }),
  GalleryFullError: class GalleryFullError extends Error {},
}));
vi.mock("@/lib/storage/image", () => ({
  ImageProcessingError: class ImageProcessingError extends Error {},
}));
vi.mock("@/lib/magic-link", () => ({
  createMagicLinkToken: (...a: unknown[]) => m.createMagicLinkToken(...a),
}));
vi.mock("@/lib/email", () => ({
  sendEmail: (...a: unknown[]) => m.sendEmail(...a),
}));
vi.mock("@/lib/email-templates", () => ({
  magicLinkEmail: async () => "<html/>",
  escapeHtml: (s: string) => s,
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";

const BASE = "http://localhost/api/public/tournaments/open-a";
const tournament = {
  id: "t1",
  name: "Open A",
  publicSlug: "open-a",
  type: "SWISS",
  checkInEnabled: true,
  heroImageUrl: null,
  rulesVersion: "v1",
};
const params = <P extends object>(p: P) => ({ params: Promise.resolve(p) });
const slug = params({ slugOrId: "open-a" });

function jsonReq(path: string, body: unknown, method = "POST"): Request {
  return new Request(`${BASE}${path}`, {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

async function expectAlerted500(res: Response, label: string, error: string) {
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error });
  expect(vi.mocked(notifyAdmin)).toHaveBeenCalledTimes(1);
  expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
    context: { route: label, status: 500 },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.resolve.mockResolvedValue(tournament);
  m.getPortalEmail.mockResolvedValue("alice@example.com");
  m.getPortalPlayerId.mockResolvedValue(null);
});

describe("unexpected failures → JSON 500 through the admin-alerting errorResponse", () => {
  test("GET audit", async () => {
    m.listAuditEvents.mockRejectedValue(new Error("db down"));
    const { GET } = await import("../audit/route");
    const res = await GET(new Request(`${BASE}/audit`), slug);
    await expectAlerted500(
      res,
      "GET /api/public/tournaments/[slugOrId]/audit",
      "apiError.internalServerError",
    );
  });

  test("POST check-in", async () => {
    m.db.player.findUnique.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "alice@example.com",
    });
    m.db.checkIn.findUnique.mockResolvedValue(null);
    m.db.checkIn.create.mockRejectedValue(new Error("connection lost"));
    const { POST } = await import("../check-in/route");
    const res = await POST(jsonReq("/check-in", { playerId: "p1" }), slug);
    await expectAlerted500(
      res,
      "POST /api/public/tournaments/[slugOrId]/check-in",
      "common.internalServerError",
    );
  });

  test("GET check-in/qr", async () => {
    m.db.player.findUnique.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "alice@example.com",
      registration: null,
    });
    m.generateQRCodeSVG.mockRejectedValue(new Error("qr lib failed"));
    const { GET } = await import("../check-in/qr/route");
    const res = await GET(new Request(`${BASE}/check-in/qr?playerId=p1`), slug);
    await expectAlerted500(
      res,
      "GET /api/public/tournaments/[slugOrId]/check-in/qr",
      "apiError.internalServerError",
    );
  });

  test("GET check-in/qr-scan", async () => {
    m.verifyCheckInSignature.mockReturnValue(true);
    m.db.player.findUnique.mockResolvedValue({ id: "p1", tournamentId: "t1", name: "Alice" });
    m.db.checkIn.upsert.mockRejectedValue(new Error("db down"));
    const { GET } = await import("../check-in/qr-scan/route");
    const res = await GET(new Request(`${BASE}/check-in/qr-scan?playerId=p1&sig=s`), slug);
    await expectAlerted500(
      res,
      "GET /api/public/tournaments/[slugOrId]/check-in/qr-scan",
      "common.internalServerError",
    );
  });

  test("PATCH highlights/[highlightId] (had no try/catch)", async () => {
    m.db.highlight.findUnique.mockResolvedValue({
      id: "h1",
      player: { id: "p1", email: "alice@example.com", tournamentId: "t1" },
    });
    m.db.highlight.update.mockRejectedValue(new Error("db down"));
    const { PATCH } = await import("../highlights/[highlightId]/route");
    const res = await PATCH(
      new Request(`${BASE}/highlights/h1`, { method: "PATCH" }),
      params({ slugOrId: "open-a", highlightId: "h1" }),
    );
    await expectAlerted500(
      res,
      "PATCH /api/public/tournaments/[slugOrId]/highlights/[highlightId]",
      "apiError.internalServerError",
    );
  });

  test("GET images", async () => {
    m.db.tournamentImage.findMany.mockRejectedValue(new Error("db down"));
    const { GET } = await import("../images/route");
    const res = await GET(new Request(`${BASE}/images`), slug);
    await expectAlerted500(
      res,
      "GET /api/public/tournaments/[slugOrId]/images",
      "apiError.internalServerError",
    );
  });

  test("POST images", async () => {
    m.db.tournamentImage.count.mockResolvedValue(0);
    m.db.player.findFirst.mockResolvedValue(null);
    m.createTournamentImage.mockRejectedValue(new Error("storage down"));
    const form = new FormData();
    form.set("file", new File([new Uint8Array(3)], "p.jpg", { type: "image/jpeg" }));
    const { POST } = await import("../images/route");
    const res = await POST(new Request(`${BASE}/images`, { method: "POST", body: form }), slug);
    await expectAlerted500(
      res,
      "POST /api/public/tournaments/[slugOrId]/images",
      "apiError.internalServerError",
    );
  });

  test("POST kiosk/submit-result", async () => {
    m.db.player.findUnique.mockResolvedValue({ id: "p1", tournamentId: "t1" });
    m.db.pairing.findUnique.mockResolvedValue({
      id: "pr1",
      whitePlayerId: "p1",
      blackPlayerId: "p2",
      result: "NOT_PLAYED",
      round: { tournamentId: "t1", status: "PAIRED" },
    });
    m.db.resultSubmission.findFirst.mockResolvedValue(null);
    m.db.$transaction.mockRejectedValue(new Error("deadlock"));
    const { POST } = await import("../kiosk/submit-result/route");
    const res = await POST(
      jsonReq("/kiosk/submit-result", { pairingId: "pr1", claimedResult: "WHITE_WIN", playerId: "p1" }),
      slug,
    );
    await expectAlerted500(
      res,
      "POST /api/public/tournaments/[slugOrId]/kiosk/submit-result",
      "common.internalServerError",
    );
  });

  test("POST magic-link", async () => {
    m.createMagicLinkToken.mockResolvedValue({ token: "tok" });
    m.sendEmail.mockRejectedValue(new Error("smtp down"));
    const { POST } = await import("../magic-link/route");
    const res = await POST(jsonReq("/magic-link", { email: "alice@example.com" }), slug);
    await expectAlerted500(
      res,
      "POST /api/public/tournaments/[slugOrId]/magic-link",
      "common.internalServerError",
    );
  });
});

describe("validation details", () => {
  test("POST images: invalid caption → 400 common.validationFailed with the issues array", async () => {
    m.db.tournamentImage.count.mockResolvedValue(0);
    const form = new FormData();
    form.set("file", new File([new Uint8Array(3)], "p.jpg", { type: "image/jpeg" }));
    form.set("caption", "x".repeat(500));
    const { POST } = await import("../images/route");
    const res = await POST(new Request(`${BASE}/images`, { method: "POST", body: form }), slug);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("common.validationFailed");
    expect(Array.isArray(body.details)).toBe(true);
    expect(body.details[0]).toMatchObject({ path: ["caption"] });
    expect(m.createTournamentImage).not.toHaveBeenCalled();
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});

describe("catch-all 400 routes keep their 400 (no alert)", () => {
  test("POST accept-rules: a DB failure stays 400 apiError.invalidRequest", async () => {
    m.db.player.findFirst.mockResolvedValue({ id: "p1" });
    m.db.player.update.mockRejectedValue(new Error("db down"));
    const { POST } = await import("../accept-rules/route");
    const res = await POST(jsonReq("/accept-rules", { playerId: "p1", rulesVersion: "v1" }), slug);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidRequest" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  test("POST accept-rules: malformed JSON stays 400 apiError.invalidRequest", async () => {
    const { POST } = await import("../accept-rules/route");
    const res = await POST(
      new Request(`${BASE}/accept-rules`, { method: "POST", body: "{oops" }),
      slug,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidRequest" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});

describe("a stray ZodError keeps the old catch's answer (400 apiError.invalidData, no details, no alert)", () => {
  test("POST check-in", async () => {
    const { ZodError } = await import("zod");
    m.db.player.findUnique.mockRejectedValue(
      new ZodError([{ code: "custom", path: ["secret"], message: "internal shape" }]),
    );
    const { POST } = await import("../check-in/route");
    const res = await POST(jsonReq("/check-in", { playerId: "p1" }), slug);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidData" });
    expect(vi.mocked(notifyAdmin)).not.toHaveBeenCalled();
  });
});
