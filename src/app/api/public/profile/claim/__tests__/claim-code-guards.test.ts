/**
 * Code-mode guard matrix + cross-mode contracts for POST /profile/claim.
 * The sibling route.test.ts owns the birth-year knowledge factor and the
 * P2002 user race; claim-email-rate-limit.test.ts owns BUG-020. This suite
 * pins: the by-code credential checks (code, on-file email requirement,
 * email binding), the code burn, the already-claimed collision, the by-code
 * rate limit wiring, invalid mode, and that no response ever leaks the raw
 * claim token.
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

const mockPlayerFindMany = vi.fn();
const mockPlayerFindFirst = vi.fn();
const mockPlayerUpdate = vi.fn();
const mockProfileFindUnique = vi.fn();
const mockProfileUpsert = vi.fn();
const mockUserFindUnique = vi.fn();
const mockUserCreate = vi.fn();
const mockTokenCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findMany: (...args: unknown[]) => mockPlayerFindMany(...args),
      findFirst: (...args: unknown[]) => mockPlayerFindFirst(...args),
      update: (...args: unknown[]) => mockPlayerUpdate(...args),
    },
    playerProfile: {
      findUnique: (...args: unknown[]) => mockProfileFindUnique(...args),
      upsert: (...args: unknown[]) => mockProfileUpsert(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
      create: (...args: unknown[]) => mockUserCreate(...args),
    },
    magicLinkToken: {
      create: (...args: unknown[]) => mockTokenCreate(...args),
    },
  },
}));

const mockSendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("@/lib/magic-link", () => ({
  generateToken: vi.fn(() => "raw-claim-token-XYZ"),
  hashToken: vi.fn(() => "hashed-token"),
  MAGIC_LINK_TTL_MS: { PROFILE_CLAIM: 15 * 60 * 1000 },
}));

const mockConsumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsumeRateLimit(...args),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function claimablePlayer(overrides: Record<string, unknown> = {}) {
  return {
    id: "player-1",
    email: "owner@example.com",
    fideId: "12345678",
    pkz: null,
    dwzIndex: null,
    nationalId: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockPlayerFindFirst.mockResolvedValue(claimablePlayer());
  mockPlayerUpdate.mockResolvedValue({});
  mockProfileFindUnique.mockResolvedValue(null);
  mockProfileUpsert.mockResolvedValue({
    id: "profile-1",
    profileKey: "fide-12345678",
  });
  mockUserFindUnique.mockResolvedValue({
    id: "user-1",
    email: "owner@example.com",
    role: "PLAYER",
  });
  mockTokenCreate.mockResolvedValue({});
  mockSendEmail.mockResolvedValue(undefined);
});

function fakeRequest(body: object, ip = "203.0.113.7"): Request {
  return {
    json: async () => body,
    headers: {
      get: (name: string) => (name === "x-forwarded-for" ? ip : null),
    },
  } as unknown as Request;
}

async function callRoute(body: object) {
  const { POST } = await import("../route");
  return (await POST(fakeRequest(body))) as unknown as {
    status: number;
    body: { error?: string; profile?: unknown; magicLinkUrl?: string };
  };
}

const codeBody = {
  mode: "code",
  claimCode: "ABC123",
  email: "owner@example.com",
};

describe("POST /profile/claim — code mode guards", () => {
  it("429s when the per-IP code limiter denies, before the code is even looked up (brute-force cap)", async () => {
    mockConsumeRateLimit.mockResolvedValue({
      allowed: false,
      retryAfterMs: 3_000_000,
    });

    const res = await callRoute(codeBody);

    expect(res.status).toBe(429);
    expect(res.body.error).toBe("tooManyRequests");
    expect(mockPlayerFindFirst).not.toHaveBeenCalled();
    expect(mockConsumeRateLimit.mock.calls[0][0]).toBe(
      "profile-claim-code:203.0.113.7",
    );
  });

  it("404s invalidClaimCode for an unknown code", async () => {
    mockPlayerFindFirst.mockResolvedValue(null);

    const res = await callRoute(codeBody);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("invalidClaimCode");
    expect(mockProfileUpsert).not.toHaveBeenCalled();
  });

  it("404s for an emailless player — the 6-char code alone is never a sufficient credential", async () => {
    mockPlayerFindFirst.mockResolvedValue(claimablePlayer({ email: null }));

    const res = await callRoute(codeBody);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("invalidClaimCode");
    expect(mockProfileUpsert).not.toHaveBeenCalled();
  });

  it("404s when the supplied email does not match the on-file email (stolen-slip rebind)", async () => {
    const res = await callRoute({
      ...codeBody,
      email: "attacker@evil.example",
    });

    expect(res.status).toBe(404);
    // Deliberately the SAME opaque error as an unknown code.
    expect(res.body.error).toBe("invalidClaimCode");
    expect(mockProfileUpsert).not.toHaveBeenCalled();
  });

  it("matches the on-file email case-insensitively (owner typing OWNER@... still claims)", async () => {
    const res = await callRoute({ ...codeBody, email: "OWNER@Example.com" });

    expect(res.status).toBe(200);
    expect(mockProfileUpsert).toHaveBeenCalledTimes(1);
  });

  it("409s profileAlreadyClaimed when a DIFFERENT user owns the profile — nothing rebound", async () => {
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: "fide-12345678",
      claimedByUserId: "user-OTHER",
    });

    const res = await callRoute(codeBody);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("profileAlreadyClaimed");
    expect(mockProfileUpsert).not.toHaveBeenCalled();
    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });

  it("re-claim by the SAME user succeeds (idempotent re-bind)", async () => {
    mockProfileFindUnique.mockResolvedValue({
      id: "profile-1",
      profileKey: "fide-12345678",
      claimedByUserId: "user-1",
    });

    const res = await callRoute(codeBody);

    expect(res.status).toBe(200);
  });

  it("burns the claim code after a successful claim (single-use)", async () => {
    const res = await callRoute(codeBody);

    expect(res.status).toBe(200);
    expect(mockPlayerUpdate).toHaveBeenCalledWith({
      where: { id: "player-1" },
      data: { claimCode: null },
    });
  });

  it("does NOT burn the code on a failed attempt (legitimate owner can still claim)", async () => {
    await callRoute({ ...codeBody, email: "attacker@evil.example" });

    expect(mockPlayerUpdate).not.toHaveBeenCalled();
  });
});

describe("POST /profile/claim — cross-mode contracts", () => {
  it("400s invalidMode for an unknown mode", async () => {
    const res = await callRoute({ mode: "sms", claimCode: "ABC123" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidMode");
  });

  it("400s invalidRequest for schema garbage inside a known mode (5-char code)", async () => {
    const res = await callRoute({ ...codeBody, claimCode: "AB1" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidRequest");
  });

  it("email mode never echoes the raw token or the magic-link URL in the response", async () => {
    mockPlayerFindMany.mockResolvedValue([
      claimablePlayer({ birthDate: null }),
    ]);

    const res = await callRoute({
      mode: "email",
      profileKey: "fide-12345678",
      fideId: "12345678",
    });

    expect(res.status).toBe(200);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("raw-claim-token-XYZ");
    expect(res.body.magicLinkUrl).toBe("(sent)");
    // …but the emailed link DOES carry it.
    const emailArg = mockSendEmail.mock.calls[0][0] as { html: string };
    expect(emailArg.html).toContain("raw-claim-token-XYZ");
  });
});
