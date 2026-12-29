import { describe, it, expect, vi, beforeEach } from "vitest";

// Same stubbing strategy as auth-config.test.ts: `next-auth` pulls in
// `next/server` at import time, and we only need the raw provider config —
// the Credentials() mock returns its config object verbatim so
// `authConfig.providers[0].authorize` is directly callable.
vi.mock("next-auth", () => ({
  default: () => ({
    handlers: {},
    signIn: vi.fn(),
    signOut: vi.fn(),
    auth: vi.fn(),
  }),
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (config: unknown) => config,
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(),
    },
  },
}));
vi.mock("@/lib/bootstrap-admin", () => ({
  bootstrapAdmin: vi.fn(),
  readAdminYml: vi.fn(() => null),
}));

const mockCompare = vi.fn();
vi.mock("bcryptjs", () => ({
  default: {
    compare: (...args: unknown[]) => mockCompare(...args),
  },
}));

const mockConsume = vi.fn();
const mockReset = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsume(...args),
  resetRateLimit: (...args: unknown[]) => mockReset(...args),
}));

import { authConfig } from "@/lib/auth";
import { db } from "@/lib/db";

const mockFindUnique = vi.mocked(db.user.findUnique);

type Authorize = (
  credentials: Record<string, unknown>,
  request: Request,
) => Promise<unknown>;

function getAuthorize(): Authorize {
  const provider = authConfig.providers[0] as unknown as {
    authorize: Authorize;
  };
  expect(typeof provider.authorize).toBe("function");
  return provider.authorize.bind(provider);
}

function fakeRequest(ip?: string): Request {
  const headers = new Map<string, string>();
  if (ip) headers.set("x-forwarded-for", ip);
  return {
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
  } as unknown as Request;
}

const USER = {
  id: "u-1",
  email: "Alice@Example.com",
  name: "Alice",
  role: "ARBITER",
  passwordHash: "$2a$12$hash",
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockFindUnique.mockResolvedValue(USER as never);
  mockCompare.mockResolvedValue(true);
});

describe("authorize — DB-backed login rate limit", () => {
  it("consumes the shared limiter with key login:<ip>:<email-lowercased>, max 10, 15-minute window", async () => {
    const authorize = getAuthorize();
    await authorize(
      { email: "Alice@Example.com", password: "secret" },
      fakeRequest("203.0.113.7"),
    );

    expect(mockConsume).toHaveBeenCalledTimes(1);
    expect(mockConsume).toHaveBeenCalledWith(
      "login:203.0.113.7:alice@example.com",
      10,
      15 * 60 * 1000,
    );
  });

  it("uses the first hop of a multi-hop x-forwarded-for", async () => {
    const authorize = getAuthorize();
    await authorize(
      { email: "a@b.c", password: "secret" },
      fakeRequest("198.51.100.9, 10.0.0.1"),
    );
    expect(mockConsume).toHaveBeenCalledWith(
      "login:198.51.100.9:a@b.c",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it('falls back to "unknown" when no x-forwarded-for header is present', async () => {
    const authorize = getAuthorize();
    await authorize({ email: "a@b.c", password: "secret" }, fakeRequest());
    expect(mockConsume).toHaveBeenCalledWith(
      "login:unknown:a@b.c",
      expect.any(Number),
      expect.any(Number),
    );
  });

  it("short-circuits to a failed login (null) when denied — no user lookup, no bcrypt compare", async () => {
    mockConsume.mockResolvedValue({ allowed: false, retryAfterMs: 60_000 });
    const authorize = getAuthorize();

    const result = await authorize(
      { email: "victim@example.com", password: "whatever" },
      fakeRequest("203.0.113.7"),
    );

    // Same user-visible shape as a bad login: authorize returns null.
    expect(result).toBeNull();
    // Cheap rejection: limiter first, nothing expensive afterwards.
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockCompare).not.toHaveBeenCalled();
  });

  it("does not consume the limiter for requests with missing credentials", async () => {
    const authorize = getAuthorize();
    const result = await authorize(
      { email: "a@b.c" },
      fakeRequest("203.0.113.7"),
    );
    expect(result).toBeNull();
    expect(mockConsume).not.toHaveBeenCalled();
  });

  it("resets the limiter key after a successful login (rate-limit.ts convention)", async () => {
    const authorize = getAuthorize();
    const result = await authorize(
      { email: "Alice@Example.com", password: "secret" },
      fakeRequest("203.0.113.7"),
    );
    expect(result).toMatchObject({ id: "u-1" });
    expect(mockReset).toHaveBeenCalledWith(
      "login:203.0.113.7:alice@example.com",
    );
  });

  it("does not reset the limiter on a failed password", async () => {
    mockCompare.mockResolvedValue(false);
    const authorize = getAuthorize();
    const result = await authorize(
      { email: "Alice@Example.com", password: "wrong" },
      fakeRequest("203.0.113.7"),
    );
    expect(result).toBeNull();
    expect(mockReset).not.toHaveBeenCalled();
  });

  it("keeps the legacy in-memory Map fully removed (allowed result proceeds to credential check)", async () => {
    // 11 attempts in a row with the limiter allowing all of them must all
    // reach the credential check — proves no second, in-process counter
    // is still layered on top.
    mockCompare.mockResolvedValue(false);
    const authorize = getAuthorize();
    for (let i = 0; i < 11; i++) {
      await authorize(
        { email: "loop@example.com", password: "wrong" },
        fakeRequest("203.0.113.7"),
      );
    }
    expect(mockCompare).toHaveBeenCalledTimes(11);
  });
});
