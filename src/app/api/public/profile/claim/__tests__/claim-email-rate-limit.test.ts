/**
 * BUG-020 exposing suite.
 *
 * The by-code claim path is per-IP rate-limited (the 6-char code has ~31
 * bits of entropy), but the by-EMAIL claim path had NO rate limit at all:
 * every request that matches a Player (public FIDE/national ID + birth
 * year — knowable facts) sends a claim email to the victim's on-file
 * address AND creates a MagicLinkToken row directly, bypassing
 * createMagicLinkToken's per-email hourly cap. Unauthenticated mail-bomb
 * + unbounded token-row growth.
 *
 * Contract: the email mode consumes a per-IP limit BEFORE any DB lookup /
 * email send, mirroring the code mode (10 per hour per IP).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
      headers: init && "headers" in init ? (init as { headers?: Record<string, string> }).headers : undefined,
    })),
  },
}));

const mockPlayerFindMany = vi.fn();
const mockProfileFindUnique = vi.fn();
const mockTokenCreate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findMany: (...args: unknown[]) => mockPlayerFindMany(...args),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    playerProfile: {
      findUnique: (...args: unknown[]) => mockProfileFindUnique(...args),
      upsert: vi.fn(),
    },
    user: { findUnique: vi.fn(), create: vi.fn() },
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
  generateToken: vi.fn(() => "raw-token"),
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
    body: { error?: string };
  };
}

const emailModeBody = {
  mode: "email",
  profileKey: "fide-12345678",
  fideId: "12345678",
  birthYear: 1985,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockConsumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockProfileFindUnique.mockResolvedValue(null);
  mockTokenCreate.mockResolvedValue({});
  mockSendEmail.mockResolvedValue(undefined);
  mockPlayerFindMany.mockResolvedValue([
    {
      id: "player-1",
      email: "victim@example.com",
      fideId: "12345678",
      pkz: null,
      dwzIndex: null,
      nationalId: null,
      birthDate: new Date("1985-06-15T00:00:00Z"),
    },
  ]);
});

describe("BUG-020: profile claim email mode must be rate-limited", () => {
  it("429s when the per-IP limiter denies — no email sent, no token row created", async () => {
    mockConsumeRateLimit.mockResolvedValue({
      allowed: false,
      retryAfterMs: 30 * 60 * 1000,
    });

    const res = await callRoute(emailModeBody);

    expect(res.status).toBe(429);
    expect(res.body.error).toBe("tooManyRequests");
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockTokenCreate).not.toHaveBeenCalled();
    // The limiter must fire before the candidate lookup leaks timing info.
    expect(mockPlayerFindMany).not.toHaveBeenCalled();
  });

  it("consumes a per-IP key distinct from the by-code limiter", async () => {
    const res = await callRoute(emailModeBody);

    expect(res.status).toBe(200);
    expect(mockConsumeRateLimit).toHaveBeenCalledTimes(1);
    const [key] = mockConsumeRateLimit.mock.calls[0] as [string];
    expect(key).toContain("203.0.113.7");
    expect(key).not.toContain("profile-claim-code:");
  });

  it("still sends exactly one claim email when the limiter allows (regression)", async () => {
    const res = await callRoute(emailModeBody);

    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockTokenCreate).toHaveBeenCalledTimes(1);
  });
});
