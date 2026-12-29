import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * BUG-018 exposing suite (BUG-011/BUG-014/BUG-017 class, public surface):
 * `await request.json()` throws a SyntaxError for malformed JSON, which none
 * of the three portal result routes caught — the catch-all answered 500
 * internalServerError for a plain client-sendable body like "{oops". The
 * routes must coalesce the parse failure so the existing Zod validation
 * answers 400 invalidData instead.
 *
 * JSON `null` (a valid JSON document) is also pinned: schema.parse(null)
 * already produced a ZodError → 400, and must stay that way.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/landing/loaders", () => ({
  LANDING_CACHE_TAGS: { highlights: "landing-highlights" },
}));

const mockPlayerFindUnique = vi.fn();
const mockPairingFindUnique = vi.fn();
const mockSubmissionFindUnique = vi.fn();
const mockSubmissionFindFirst = vi.fn();
const mockSubmissionUpdate = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findUnique: (...args: unknown[]) => mockPlayerFindUnique(...args),
    },
    pairing: {
      findUnique: (...args: unknown[]) => mockPairingFindUnique(...args),
    },
    resultSubmission: {
      findUnique: (...args: unknown[]) => mockSubmissionFindUnique(...args),
      findFirst: (...args: unknown[]) => mockSubmissionFindFirst(...args),
      update: (...args: unknown[]) => mockSubmissionUpdate(...args),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(fn),
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...args: unknown[]) => mockGetPortalEmail(...args),
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("@/lib/highlights/detect", () => ({
  detectHighlights: vi.fn(() => []),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

/** A request whose body is not valid JSON — exactly what fetch/curl deliver. */
function malformedRequest(): Request {
  return {
    json: async () => {
      // What the real Request.json() throws on "{oops".
      throw new SyntaxError("Unexpected token o in JSON at position 1");
    },
  } as unknown as Request;
}

/** The valid JSON document `null` — request.json() resolves to null. */
function jsonNullRequest(): Request {
  return { json: async () => null } as unknown as Request;
}

const params = { params: Promise.resolve({ slugOrId: "tournament-A" }) };

type RouteResponse = { status: number; body: { error?: string } };

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    resultEntryMode: "BOTH_CONFIRM",
    publicSlug: "tournament-a",
    name: "Tournament A",
  });
  mockGetPortalEmail.mockResolvedValue("player@example.com");
});

describe("POST /results — malformed body", () => {
  it("answers 400 invalidData (not 500) for malformed JSON", async () => {
    const { POST } = await import("../route");
    const res = (await POST(malformedRequest(), params)) as unknown as RouteResponse;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    // The parse failure must short-circuit before any lookup or write.
    expect(mockPlayerFindUnique).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("answers 400 invalidData for the JSON document null", async () => {
    const { POST } = await import("../route");
    const res = (await POST(jsonNullRequest(), params)) as unknown as RouteResponse;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
  });
});

describe("POST /results/confirm — malformed body", () => {
  it("answers 400 invalidData (not 500) for malformed JSON", async () => {
    const { POST } = await import("../confirm/route");
    const res = (await POST(malformedRequest(), params)) as unknown as RouteResponse;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(mockSubmissionFindUnique).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("answers 400 invalidData for the JSON document null", async () => {
    const { POST } = await import("../confirm/route");
    const res = (await POST(jsonNullRequest(), params)) as unknown as RouteResponse;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
  });
});

describe("POST /results/dispute — malformed body", () => {
  it("answers 400 invalidData (not 500) for malformed JSON", async () => {
    const { POST } = await import("../dispute/route");
    const res = (await POST(malformedRequest(), params)) as unknown as RouteResponse;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(mockSubmissionFindUnique).not.toHaveBeenCalled();
    expect(mockSubmissionUpdate).not.toHaveBeenCalled();
  });

  it("answers 400 invalidData for the JSON document null", async () => {
    const { POST } = await import("../dispute/route");
    const res = (await POST(jsonNullRequest(), params)) as unknown as RouteResponse;
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
  });
});
