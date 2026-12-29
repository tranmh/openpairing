import { describe, test, expect, vi, beforeEach } from "vitest";

// BUG-025: POST /api/events ran `const body = await request.json();` bare
// inside a try/catch that only special-cases ZodError — a client-sendable
// malformed JSON body ("{oops") throws a SyntaxError, which is NOT a
// ZodError, so it fell through to the generic 500 internalServerError
// instead of a 400. Same class as BUG-018/019/013-017 fixed on other
// routes; this is the last unswept spot in the events resource.

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(),
  canManageTournaments: (role: string) =>
    role === "ADMIN" || role === "SUPER_ADMIN" || role === "ARBITER",
}));
vi.mock("@/lib/db", () => ({
  db: {
    event: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  },
}));

import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { POST } from "../route";

const mockRequireAuth = vi.mocked(requireAuth);
const mockCreate = vi.mocked(db.event.create);
const mockFindUnique = vi.mocked(db.event.findUnique);

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue({
    session: {} as never,
    user: { id: "u1", role: "ARBITER", email: "u@x", name: "U" } as never,
  });
  mockFindUnique.mockResolvedValue(null as never);
});

function malformedRequest(): Request {
  return new Request("http://localhost/api/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not-json",
  });
}

describe("POST /api/events — malformed JSON body (BUG-025)", () => {
  test("returns 400 (not 500) and does not create an event", async () => {
    const res = await POST(malformedRequest());
    expect(res.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
