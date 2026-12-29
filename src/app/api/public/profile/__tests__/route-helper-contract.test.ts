/**
 * /api/public/profile/** — route-helper sweep contract
 * (docs/plans/api-route-helpers-sweep-guide.md).
 *
 * - [key]/erase and [key]/export had no try/catch: an unexpected failure
 *   escaped to Next's default 500. They now answer 500
 *   apiError.internalServerError through the admin-alerting errorResponse.
 * - claim keeps its catch-all: every failure (malformed or `null` body,
 *   schema garbage, a DB error) stays 400 apiError.invalidRequest without
 *   `details` and without an alert.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireAuth: vi.fn(async () => ({ user: { id: "u1" }, session: { user: { id: "u1" } } })),
}));
const profileFindUnique = vi.fn();
const playerFindFirst = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    playerProfile: { findUnique: (...a: unknown[]) => profileFindUnique(...a) },
    player: { findFirst: (...a: unknown[]) => playerFindFirst(...a) },
  },
}));
const consumeRateLimit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: (...a: unknown[]) => consumeRateLimit(...a),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));

import { notifyAdmin } from "@/lib/notify/notify-admin";

const params = Promise.resolve({ key: "fide-1" });
const url = "http://localhost:3000/api/public/profile";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  consumeRateLimit.mockResolvedValue({ allowed: true, retryAfterMs: 0 });
});

describe("profile/[key] routes: unexpected failure → alerting 500", () => {
  const cases = [
    {
      label: "POST /api/public/profile/[key]/erase",
      call: async () => (await import("../[key]/erase/route")).POST(new Request(`${url}/fide-1/erase`, { method: "POST" }), { params }),
    },
    {
      label: "DELETE /api/public/profile/[key]/erase",
      call: async () => (await import("../[key]/erase/route")).DELETE(new Request(`${url}/fide-1/erase`, { method: "DELETE" }), { params }),
    },
    {
      label: "GET /api/public/profile/[key]/export",
      call: async () => (await import("../[key]/export/route")).GET(new Request(`${url}/fide-1/export`), { params }),
    },
  ];

  it.each(cases)("$label", async ({ label, call }) => {
    profileFindUnique.mockRejectedValue(new Error("db down"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "apiError.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });
});

describe("POST /profile/claim keeps its 400 catch-all", () => {
  const post = async (body: string) => {
    const { POST } = await import("../claim/route");
    return POST(new Request(`${url}/claim`, { method: "POST", body }));
  };

  it.each([
    ["malformed JSON", "{"],
    ["a JSON null body", "null"],
    ["schema garbage in code mode", JSON.stringify({ mode: "code", claimCode: "ABC", email: "x" })],
  ])("%s → 400 invalidRequest without details or alert", async (_name, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidRequest" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("a DB failure → 400 invalidRequest, no alert", async () => {
    playerFindFirst.mockRejectedValue(new Error("db down"));
    const res = await post(JSON.stringify({ mode: "code", claimCode: "ABC123", email: "a@b.de" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidRequest" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("an unknown mode → 400 invalidMode", async () => {
    const res = await post(JSON.stringify({ mode: "nope" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "apiError.invalidMode" });
  });
});
