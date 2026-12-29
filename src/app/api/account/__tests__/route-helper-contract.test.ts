/**
 * /api/account/* — the route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md)
 * routes uncaught failures through the admin-alerting errorResponse (these
 * routes had no catch before; malformed JSON and Zod 400s were already
 * handled and are unchanged).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/api-token/session", () => ({ requireCookieSession: vi.fn() }));
vi.mock("@/lib/api-token/manage", () => ({ revokeAllApiTokensForUser: vi.fn() }));
vi.mock("@/lib/session-cookie", () => ({ mintAndSetSessionCookie: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/profile/split-player", () => ({ splitPlayer: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique: vi.fn() } } }));

import { db } from "@/lib/db";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { requireCookieSession } from "@/lib/api-token/session";
import { requireAuth } from "@/lib/auth-helpers";
import { splitPlayer } from "@/lib/profile/split-player";
import { POST as changePassword } from "../change-password/route";
import { POST as split } from "../players/[profileKey]/split/route";

type Mock = { body: Record<string, unknown>; status: number };
const withBody = (body: unknown) => ({ json: vi.fn(async () => body) }) as unknown as Request;

function expectAlert(route: string) {
  expect(notifyAdmin).toHaveBeenCalledWith(
    expect.objectContaining({ context: expect.objectContaining({ route, status: 500 }) }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("account routes: uncaught failures alert the admin", () => {
  test("POST /account/change-password → 500 apiError.internalServerError + alert", async () => {
    vi.mocked(requireCookieSession).mockResolvedValue({
      user: { id: "u1" },
      expires: "2099-01-01",
    } as never);
    vi.mocked(db.user.findUnique).mockRejectedValue(new Error("db down"));

    const res = (await changePassword(
      withBody({ currentPassword: "old-pass", newPassword: "new-password" }),
    )) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "apiError.internalServerError" });
    expectAlert("POST /api/account/change-password");
  });

  test("POST /account/players/[profileKey]/split → 500 common.internalServerError + alert", async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      session: { user: { id: "u1" } },
      user: { id: "u1", role: "PLAYER", email: "u1@x", name: "U1" },
      authKind: "cookie",
    } as never);
    vi.mocked(splitPlayer).mockRejectedValue(new Error("db down"));

    const res = (await split(withBody({ email: "new@x.de" }), {
      params: Promise.resolve({ profileKey: "pk1" }),
    })) as unknown as Mock;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expectAlert("POST /api/account/players/[profileKey]/split");
  });
});
