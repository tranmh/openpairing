/**
 * BUG-019 exposing suite (BUG-011/014/017/018 class, Batch 20 sweep).
 *
 * The public portal-family POST routes register/, magic-link/ and check-in/
 * ran `await request.json()` bare, so a client-sendable malformed body
 * ("{oops", wrong content-type) threw a SyntaxError that the catch-all
 * converted into a 500 internalServerError. images/ POST had the formData
 * variant of the same hole: `await request.formData()` rejects on a
 * non-multipart body and also surfaced as a 500.
 *
 * Contract: a body the client can trivially send malformed must answer 400
 * with the route's own invalid-data key, before any write/send side effect.
 * (byes/, disputes/ and profile/claim already coalesce to 400 via their
 * catch-alls; kiosk/submit-result already had the `.catch(() => null)`
 * guard — those are pinned by their own suites.)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const mockResolve = vi.fn();
// Signed out; no limits here (src/lib/registration/__tests__/self-registration.pglite.test.ts has both).
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/address-limit", () => ({ addressMayTry: async () => true, mailboxMayTry: async () => true }));
vi.mock("@/lib/rounds/lock", () => ({ lockTournamentRow: async () => null }));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...args: unknown[]) => mockGetPortalEmail(...args),
}));

vi.mock("@/lib/invite-token", () => ({
  checkInviteAccess: vi.fn(() => ({ allowed: true })),
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/email-templates", () => ({
  registrationReceivedEmail: vi.fn(async () => "<html/>"),
  magicLinkEmail: vi.fn(async () => "<html/>"),
}));

vi.mock("@/lib/landing/ical", () => ({
  buildSingleEvent: vi.fn(() => ({ value: undefined })),
}));

vi.mock("@/lib/landing/base-url", () => ({
  getBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("@/lib/profile/load-profile-data", () => ({
  recognizeReturningPlayer: vi.fn(async () => null),
}));

const mockFindOrCreatePlayerUser = vi.fn(async (..._args: unknown[]) => ({
  id: "user-1",
  email: "player@example.com",
  role: "PLAYER",
}));
vi.mock("@/lib/profile/user-resolver", () => ({
  findOrCreatePlayerUser: (...args: unknown[]) =>
    mockFindOrCreatePlayerUser(...args),
}));

const mockCreateMagicLinkToken = vi.fn();
vi.mock("@/lib/magic-link", () => ({
  generateToken: () => "tok",
  hashToken: () => "hash",
  createMagicLinkToken: (...args: unknown[]) =>
    mockCreateMagicLinkToken(...args),
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
}));

vi.mock("@/lib/audit/log", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/audit/actor", () => ({
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

const mockCreateTournamentImage = vi.fn();
vi.mock("@/lib/images/service", () => ({
  createTournamentImage: (...args: unknown[]) =>
    mockCreateTournamentImage(...args),
  serializeImage: (img: { id: string }) => ({ id: img.id }),
  serializePublicImage: (img: { id: string }) => ({ id: img.id }),
  GalleryFullError: class GalleryFullError extends Error {},
}));

vi.mock("@/lib/storage/image", () => ({
  ImageProcessingError: class ImageProcessingError extends Error {
    constructor(
      msg: string,
      public code: string,
    ) {
      super(msg);
    }
  },
}));

const mockRegistrationCreate = vi.fn();
const mockCheckInCreate = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
    stageGroup: { findMany: async () => [], count: async () => 0 },
    registration: {
      create: (...args: unknown[]) => mockRegistrationCreate(...args),
      findMany: vi.fn(async () => []),
    },
    player: {
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
    },
    checkIn: {
      findUnique: vi.fn(async () => null),
      create: (...args: unknown[]) => mockCheckInCreate(...args),
    },
    tournamentImage: {
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => []),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(fn),
  },
}));

const tournament = {
  id: "tournament-A",
  name: "Open A",
  publicSlug: "open-a",
  status: "SETUP",
  registrationOpen: true,
  registrationDeadline: null,
  rulesVersion: null,
  privacyVersion: "v1",
  checkInEnabled: true,
  dateFrom: null,
  dateTo: null,
  location: null,
  heroImageUrl: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(tournament);
  mockGetPortalEmail.mockResolvedValue("player@example.com");
  mockCreateMagicLinkToken.mockResolvedValue({ token: "tok" });
  mockFindOrCreatePlayerUser.mockResolvedValue({
    id: "user-1",
    email: "player@example.com",
    role: "PLAYER",
  });
});

const params = { params: Promise.resolve({ slugOrId: "open-a" }) };

/** Request whose body cannot be parsed — what the runtime produces for
 *  "{oops" or a wrong content-type. */
function malformedJsonRequest(): Request {
  return {
    json: () => Promise.reject(new SyntaxError("Unexpected token o in JSON")),
    url: "http://localhost:3000/api/public/tournaments/open-a/register",
    headers: { get: () => null },
  } as unknown as Request;
}

function jsonNullRequest(): Request {
  return {
    json: async () => null,
    url: "http://localhost:3000/api/public/tournaments/open-a/register",
    headers: { get: () => null },
  } as unknown as Request;
}

type RouteResult = { status: number; body: { error?: string } };

describe("BUG-019: malformed request body must answer 400, not 500", () => {
  it("register POST: malformed JSON → 400 invalidRegistrationData, nothing created, no email", async () => {
    const { POST } = await import("../register/route");
    const res = (await POST(
      malformedJsonRequest(),
      params,
    )) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidRegistrationData");
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockRegistrationCreate).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("register POST: JSON document `null` → 400 (the `'players' in body` probe must not throw)", async () => {
    const { POST } = await import("../register/route");
    const res = (await POST(
      jsonNullRequest(),
      params,
    )) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidRegistrationData");
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("magic-link POST: malformed JSON → 400 invalidEmailAddress, no token, no email", async () => {
    const { POST } = await import("../magic-link/route");
    const res = (await POST(
      malformedJsonRequest(),
      params,
    )) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidEmailAddress");
    expect(mockCreateMagicLinkToken).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("magic-link POST: JSON document `null` stays 400 (pin, ZodError path)", async () => {
    const { POST } = await import("../magic-link/route");
    const res = (await POST(
      jsonNullRequest(),
      params,
    )) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidEmailAddress");
  });

  it("check-in POST: malformed JSON → 400 invalidData, no check-in row", async () => {
    const { POST } = await import("../check-in/route");
    const res = (await POST(
      malformedJsonRequest(),
      params,
    )) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(mockCheckInCreate).not.toHaveBeenCalled();
  });

  it("check-in POST: JSON document `null` stays 400 (pin, ZodError path)", async () => {
    const { POST } = await import("../check-in/route");
    const res = (await POST(
      jsonNullRequest(),
      params,
    )) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
  });

  it("images POST: non-multipart body (formData() rejects) → 400 imageUploadEmpty, no image created", async () => {
    const { POST } = await import("../images/route");
    const req = {
      formData: () =>
        Promise.reject(
          new TypeError("Could not parse content as FormData."),
        ),
      url: "http://localhost:3000/api/public/tournaments/open-a/images",
      headers: { get: () => null },
    } as unknown as Request;

    const res = (await POST(req, params)) as unknown as RouteResult;

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("imageUploadEmpty");
    expect(mockCreateTournamentImage).not.toHaveBeenCalled();
  });
});
