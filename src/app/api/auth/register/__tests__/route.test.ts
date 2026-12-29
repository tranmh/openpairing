import { describe, test, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      count: vi.fn(),
    },
  },
}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn(async () => "hashed"),
  },
}));

vi.mock("@/lib/notify/notify-user-registered", () => ({
  notifyUserRegistered: vi.fn(async () => {}),
}));

const mockConsume = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...args: unknown[]) => mockConsume(...args),
  resetRateLimit: vi.fn(),
}));

import { db } from "@/lib/db";
import { notifyUserRegistered } from "@/lib/notify/notify-user-registered";

const mockFindUnique = vi.mocked(db.user.findUnique);
const mockCreate = vi.mocked(db.user.create);
const mockCount = vi.mocked(db.user.count);
const mockNotify = vi.mocked(notifyUserRegistered);

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const env = process.env as Record<string, string | undefined>;

beforeEach(() => {
  vi.clearAllMocks();
  mockFindUnique.mockResolvedValue(null);
  mockCreate.mockResolvedValue({ id: "u-1" } as never);
  mockCount.mockResolvedValue(7);
  mockConsume.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

afterEach(() => {
  env.NODE_ENV = ORIGINAL_NODE_ENV;
  vi.resetModules();
});

function fakeRequest(opts: {
  body?: unknown;
  ip?: string;
  rawBody?: string;
}): Request {
  const headers = new Map<string, string>();
  if (opts.ip) headers.set("x-forwarded-for", opts.ip);
  return {
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    json: async () => {
      if (opts.rawBody !== undefined) {
        // Force a JSON parse error path
        return JSON.parse(opts.rawBody);
      }
      return opts.body;
    },
  } as unknown as Request;
}

describe("POST /api/auth/register", () => {
  test("returns 201 and fires notifyUserRegistered exactly once on success", async () => {
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: { name: "Alice", email: "alice@example.com", password: "Pass1234" },
      }),
    )) as unknown as { status: number; body: { success?: boolean } };

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith({
      name: "Alice",
      email: "alice@example.com",
      role: "PLAYER",
      totalUsers: 7,
    });
  });

  test("defaults to PLAYER role when `role` is omitted from the request body", async () => {
    const { POST } = await import("../route");
    await POST(
      fakeRequest({
        body: { name: "Eve", email: "eve@example.com", password: "Pass1234" },
      }),
    );

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const createArgs = mockCreate.mock.calls[0]?.[0] as { data: { role?: string } };
    expect(createArgs.data.role).toBe("PLAYER");
  });

  test("persists role=PLAYER when explicitly submitted", async () => {
    const { POST } = await import("../route");
    await POST(
      fakeRequest({
        body: {
          name: "Phil Player",
          email: "phil@example.com",
          password: "Pass1234",
          role: "PLAYER",
        },
      }),
    );
    const createArgs = mockCreate.mock.calls[0]?.[0] as { data: { role?: string } };
    expect(createArgs.data.role).toBe("PLAYER");
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({ role: "PLAYER" }),
    );
  });

  test("persists role=ARBITER when explicitly submitted", async () => {
    const { POST } = await import("../route");
    await POST(
      fakeRequest({
        body: {
          name: "Anna Arbiter",
          email: "anna@example.com",
          password: "Pass1234",
          role: "ARBITER",
        },
      }),
    );
    const createArgs = mockCreate.mock.calls[0]?.[0] as { data: { role?: string } };
    expect(createArgs.data.role).toBe("ARBITER");
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({ role: "ARBITER" }),
    );
  });

  test("rejects ADMIN with 400 — anonymous registrants must not self-grant admin", async () => {
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: {
          name: "Evil",
          email: "evil@example.com",
          password: "Pass1234",
          role: "ADMIN",
        },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("rejects a garbage role string with 400", async () => {
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: {
          name: "Garbage",
          email: "g@example.com",
          password: "Pass1234",
          role: "SUPERUSER",
        },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("returns 409 and does NOT notify when email already exists", async () => {
    mockFindUnique.mockResolvedValueOnce({ id: "existing" } as never);
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: { name: "Alice", email: "alice@example.com", password: "Pass1234" },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(409);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("returns 400 and does NOT notify on validation failure", async () => {
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: { name: "", email: "not-an-email", password: "short" },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("returns 400 and does NOT notify when body is not valid JSON", async () => {
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({ rawBody: "not-json" }),
    )) as unknown as { status: number };

    expect(res.status).toBe(400);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("returns 429 and does NOT notify when the shared rate limiter denies", async () => {
    // Now backed by a DB-shared limiter (consumeRateLimit) so the test
    // simply asserts the 429 path when consume returns allowed=false.
    mockConsume.mockResolvedValueOnce({ allowed: false, retryAfterMs: 60_000 });
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        ip: "10.0.0.1",
        body: { name: "Alice", email: "a@example.com", password: "Pass1234" },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(429);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("rate limit is enforced in non-production envs (regression: prior code disabled it)", async () => {
    // Previously `if (process.env.NODE_ENV !== "production") return false`
    // disabled the limiter outside prod, so any preview/staging deploy was
    // open to mass-registration. The shared limiter is unconditional now.
    env.NODE_ENV = "development";
    mockConsume.mockResolvedValueOnce({ allowed: false, retryAfterMs: 60_000 });
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({ body: { name: "Alice", email: "a@example.com", password: "Pass1234" } }),
    )) as unknown as { status: number };

    expect(res.status).toBe(429);
  });

  test("returns 409 (not 500) when create loses a unique-email race (P2002)", async () => {
    // Concurrent same-email signups: both pass the findUnique pre-check,
    // one create wins, the loser throws P2002. Must map to the same 409
    // the pre-check returns — never an uncaught 500.
    mockFindUnique.mockResolvedValueOnce(null);
    mockCreate.mockRejectedValueOnce({ code: "P2002" });

    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: { name: "Alice", email: "alice@example.com", password: "Pass1234" },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(409);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("non-unique-violation create errors become a 500, not a 409 (no blanket swallow)", async () => {
    mockFindUnique.mockResolvedValueOnce(null);
    mockCreate.mockRejectedValueOnce(new Error("connection lost"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: { name: "Alice", email: "alice@example.com", password: "Pass1234" },
      }),
    )) as unknown as { status: number };
    // route() maps the rethrown error to 500 through the admin-alerting
    // errorResponse (was an uncaught rejection).
    expect(res.status).toBe(500);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test("still returns 201 even when notifyUserRegistered rejects (fire-and-forget)", async () => {
    mockNotify.mockImplementationOnce(async () => {
      throw new Error("smtp explosion");
    });
    const { POST } = await import("../route");
    const res = (await POST(
      fakeRequest({
        body: { name: "Alice", email: "alice@example.com", password: "Pass1234" },
      }),
    )) as unknown as { status: number };

    expect(res.status).toBe(201);
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });
});
