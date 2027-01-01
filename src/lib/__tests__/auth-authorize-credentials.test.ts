import { describe, it, expect, vi, beforeEach } from "vitest";

// Credentials-authorize branches the rate-limit suite does not cover
// (passwordless rejection, admin self-heal, success shape) plus the jwt /
// session callbacks, which no test exercised at all. Mocking strategy
// mirrors auth-login-rate-limit.test.ts.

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
      findFirst: vi.fn(),
    },
  },
}));

const mockBootstrapAdmin = vi.fn();
const mockReadAdminYml = vi.fn();
vi.mock("@/lib/bootstrap-admin", () => ({
  bootstrapAdmin: (...args: unknown[]) => mockBootstrapAdmin(...args),
  readAdminYml: (...args: unknown[]) => mockReadAdminYml(...args),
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
const mockFindFirst = vi.mocked(db.user.findFirst);

type Authorize = (
  credentials: Record<string, unknown>,
  request: Request,
) => Promise<unknown>;

function getAuthorize(): Authorize {
  const provider = authConfig.providers[0] as unknown as { authorize: Authorize };
  return provider.authorize.bind(provider);
}

function fakeRequest(): Request {
  return {
    headers: { get: () => null },
  } as unknown as Request;
}

const USER = {
  id: "u-1",
  email: "alice@example.com",
  name: "Alice",
  role: "ARBITER",
  passwordHash: "$2a$12$hash",
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
  mockReadAdminYml.mockReturnValue(null);
  mockFindUnique.mockResolvedValue(USER as never);
  mockFindFirst.mockResolvedValue(null);
  mockCompare.mockResolvedValue(true);
});

describe("authorize — passwordless (Phase C) accounts", () => {
  it("rejects credentials sign-in for a user with passwordHash null, without calling bcrypt", async () => {
    // PLAYER Users authenticate exclusively via the USER_AUTH magic-link
    // path. Credentials login must fail closed for them — and must never
    // hand a null hash to bcrypt.compare (which would throw).
    mockFindUnique.mockResolvedValue({
      ...USER,
      role: "PLAYER",
      passwordHash: null,
    } as never);
    const authorize = getAuthorize();

    const result = await authorize(
      { email: "alice@example.com", password: "anything" },
      fakeRequest(),
    );
    expect(result).toBeNull();
    expect(mockCompare).not.toHaveBeenCalled();
    // A rejected passwordless login is a failed login — no limiter amnesty.
    expect(mockReset).not.toHaveBeenCalled();
  });
});

describe("authorize — success shape", () => {
  it("returns id/email/name/role/mustChangePassword from the DB row (never the passwordHash)", async () => {
    mockFindUnique.mockResolvedValue({
      ...USER,
      role: "SUPER_ADMIN",
      mustChangePassword: true,
    } as never);
    const authorize = getAuthorize();

    const result = await authorize(
      { email: "alice@example.com", password: "pw" },
      fakeRequest(),
    );
    expect(result).toEqual({
      id: "u-1",
      email: "alice@example.com",
      name: "Alice",
      role: "SUPER_ADMIN",
      mustChangePassword: true,
    });
  });
});

describe("authorize — the spelling of the address", () => {
  it("finds an account stored in another spelling, but prefers the exact one", async () => {
    mockFindUnique.mockResolvedValueOnce(null);
    mockFindFirst.mockResolvedValueOnce({ ...USER, email: "Alice@Example.com" } as never);
    const authorize = getAuthorize();
    expect(await authorize({ email: "alice@example.com", password: "pw" }, fakeRequest())).toMatchObject({ id: "u-1" });

    mockFindFirst.mockClear();
    await authorize({ email: "alice@example.com", password: "pw" }, fakeRequest());
    expect(mockFindFirst).not.toHaveBeenCalled();
  });
});

describe("authorize — admin self-heal via admin.yml", () => {
  it("re-runs bootstrapAdmin when the missing email matches admin.yml, then retries the lookup", async () => {
    mockReadAdminYml.mockReturnValue({ email: "admin@x.com", password: "pw" });
    mockFindUnique
      .mockResolvedValueOnce(null as never) // row missing (e.g. after TRUNCATE)
      .mockResolvedValueOnce({
        ...USER,
        id: "admin-1",
        email: "admin@x.com",
        role: "SUPER_ADMIN",
      } as never); // healed
    const authorize = getAuthorize();

    const result = await authorize(
      { email: "admin@x.com", password: "pw" },
      fakeRequest(),
    );
    expect(mockBootstrapAdmin).toHaveBeenCalledTimes(1);
    expect(mockFindUnique).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ id: "admin-1", role: "SUPER_ADMIN" });
  });

  it("does NOT trigger the heal for a non-admin unknown email (no bootstrap oracle)", async () => {
    mockReadAdminYml.mockReturnValue({ email: "admin@x.com", password: "pw" });
    mockFindUnique.mockResolvedValue(null as never);
    const authorize = getAuthorize();

    const result = await authorize(
      { email: "random@x.com", password: "pw" },
      fakeRequest(),
    );
    expect(result).toBeNull();
    expect(mockBootstrapAdmin).not.toHaveBeenCalled();
  });

  it("does NOT trigger the heal when admin.yml is absent", async () => {
    mockReadAdminYml.mockReturnValue(null);
    mockFindUnique.mockResolvedValue(null as never);
    const authorize = getAuthorize();

    expect(
      await authorize({ email: "admin@x.com", password: "pw" }, fakeRequest()),
    ).toBeNull();
    expect(mockBootstrapAdmin).not.toHaveBeenCalled();
  });

  it("fails the login (null, no crash) when bootstrapAdmin itself throws", async () => {
    mockReadAdminYml.mockReturnValue({ email: "admin@x.com", password: "pw" });
    mockFindUnique.mockResolvedValue(null as never);
    mockBootstrapAdmin.mockRejectedValue(new Error("db down"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const authorize = getAuthorize();

    const result = await authorize(
      { email: "admin@x.com", password: "pw" },
      fakeRequest(),
    );
    expect(result).toBeNull();
    errSpy.mockRestore();
  });
});

describe("jwt callback — claim propagation", () => {
  type JwtCallback = (args: {
    token: Record<string, unknown>;
    user?: Record<string, unknown>;
  }) => Promise<Record<string, unknown>>;
  const jwt = authConfig.callbacks!.jwt as unknown as JwtCallback;

  it("copies role, id, and mustChangePassword from the user at sign-in", async () => {
    const token = await jwt({
      token: {},
      user: { id: "u-1", role: "ARBITER", mustChangePassword: true },
    });
    expect(token).toEqual({
      id: "u-1",
      role: "ARBITER",
      mustChangePassword: true,
      // Final review M2: the sign-in time, kept across refreshes.
      signedInAt: expect.any(Number),
    });
  });

  it("defaults mustChangePassword to false when the user carries none", async () => {
    const token = await jwt({
      token: {},
      user: { id: "u-1", role: "PLAYER" },
    });
    expect(token.mustChangePassword).toBe(false);
  });

  it("only sets impersonatedBy when present on the user", async () => {
    const plain = await jwt({ token: {}, user: { id: "u-1", role: "ARBITER" } });
    expect(plain).not.toHaveProperty("impersonatedBy");

    const impersonated = await jwt({
      token: {},
      user: {
        id: "u-1",
        role: "ARBITER",
        impersonatedBy: { id: "admin-1", name: "Admin", email: "a@x" },
      },
    });
    expect(impersonated.impersonatedBy).toEqual({
      id: "admin-1",
      name: "Admin",
      email: "a@x",
    });
  });

  it("leaves an existing token unchanged on refresh (no user object)", async () => {
    const existing = { id: "u-1", role: "ADMIN", mustChangePassword: false };
    const token = await jwt({ token: { ...existing } });
    expect(token).toEqual(existing);
  });
});

describe("session callback — token → session mapping", () => {
  type SessionCallback = (args: {
    session: { user?: Record<string, unknown> };
    token: Record<string, unknown>;
  }) => Promise<{ user?: Record<string, unknown> }>;
  const session = authConfig.callbacks!.session as unknown as SessionCallback;

  it("maps role, id, and mustChangePassword onto session.user", async () => {
    const result = await session({
      session: { user: {} },
      token: { id: "u-1", role: "SUPER_ADMIN", mustChangePassword: true },
    });
    expect(result.user).toEqual({
      id: "u-1",
      role: "SUPER_ADMIN",
      mustChangePassword: true,
    });
  });

  it("defaults mustChangePassword to false for tokens minted before the field existed", async () => {
    const result = await session({
      session: { user: {} },
      token: { id: "u-1", role: "PLAYER" },
    });
    expect(result.user?.mustChangePassword).toBe(false);
  });

  it("only exposes impersonatedBy when the token carries it", async () => {
    const plain = await session({
      session: { user: {} },
      token: { id: "u-1", role: "ARBITER" },
    });
    expect(plain.user).not.toHaveProperty("impersonatedBy");

    const impersonated = await session({
      session: { user: {} },
      token: {
        id: "u-1",
        role: "ARBITER",
        impersonatedBy: { id: "admin-1", name: "Admin", email: "a@x" },
      },
    });
    expect(impersonated.user?.impersonatedBy).toEqual({
      id: "admin-1",
      name: "Admin",
      email: "a@x",
    });
  });
});
