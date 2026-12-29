import { describe, test, expect, vi, beforeEach } from "vitest";

// RISK-033: POST /api/auth/register looks up and creates User rows with
// the RAW-case email the caller submits — every OTHER User-creation write
// path in this codebase (findOrCreatePlayerUser, splitPlayer,
// createUserAuthToken, magic-link) normalizes with .toLowerCase().trim()
// first (the BUG-004 convention). User.email is a plain `@unique String`
// column (no citext, no functional lower() index — see
// prisma/schema.prisma), so Postgres treats "Bob@Example.com" and
// "bob@example.com" as different values: registering a case-variant of an
// email that already has a User row (via register OR any of the
// normalized paths) silently creates a SECOND, distinct account instead of
// the expected 409 emailAlreadyRegistered.
//
// This is deliberately an it.fails, NOT a fix here: /api/auth/register is
// the only route in this batch's scope, but the credentials login lookup
// in src/lib/auth.ts ALSO uses the raw-case email with no normalization
// (only the rate-limit key is lowercased). Normalizing register in
// isolation would store every new registrant's email lowercased while
// login still looks up whatever case the user types — a user who
// registers as "Alice@Example.com" and later logs in typing that exact
// same string (which works today) would then get a 401, since the stored
// row would be "alice@example.com". Fixing this bug needs a coordinated
// change across register AND src/lib/auth.ts (outside this batch's
// route-only scope) in one commit — flagged per the "shared-helper fix
// outside scope -> RISK" guardrail.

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
vi.mock("bcryptjs", () => ({ default: { hash: vi.fn(async () => "hashed") } }));
vi.mock("@/lib/notify/notify-user-registered", () => ({
  notifyUserRegistered: vi.fn(async () => {}),
}));
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterMs: 0 })),
  resetRateLimit: vi.fn(),
}));

import { db } from "@/lib/db";

const mockFindUnique = vi.mocked(db.user.findUnique);
const mockCreate = vi.mocked(db.user.create);
const mockCount = vi.mocked(db.user.count);

function fakeRequest(body: unknown): Request {
  return {
    headers: { get: () => null },
    json: async () => body,
  } as unknown as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreate.mockResolvedValue({ id: "u-new" } as never);
  mockCount.mockResolvedValue(1);

  // Simulate Postgres's default case-sensitive collation on a plain
  // `String @unique` column: only an EXACT-case match is "found".
  const existingRow = { id: "existing", email: "bob@example.com" };
  mockFindUnique.mockImplementation((async ({ where }: { where: { email: string } }) => {
    return where.email === existingRow.email ? existingRow : null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any);
});

describe("POST /api/auth/register — email case-sensitivity (RISK-033)", () => {
  test.fails(
    "registering an existing email with different case is rejected, not duplicated",
    async () => {
      const { POST } = await import("../route");
      const res = (await POST(
        fakeRequest({
          name: "Bob Two",
          email: "BOB@EXAMPLE.COM",
          password: "Pass1234",
        }),
      )) as unknown as { status: number };

      // Today this 201s and calls create() a second time for "the same"
      // address — a duplicate, case-variant account. It should 409.
      expect(res.status).toBe(409);
      expect(mockCreate).not.toHaveBeenCalled();
    },
  );
});
