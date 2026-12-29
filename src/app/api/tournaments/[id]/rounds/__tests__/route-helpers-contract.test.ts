/**
 * POST /api/tournaments/[id]/rounds after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): an unexpected failure still
 * answers 500 common.internalServerError, and now also raises an admin alert
 * keyed by the route label.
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
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/pairing/round-generation/prelude", () => ({
  prepareRoundGeneration: vi.fn(),
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { prepareRoundGeneration } from "@/lib/pairing/round-generation/prelude";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
});

function callPost() {
  return import("../route").then(({ POST }) =>
    POST(new Request("http://x/api/tournaments/t1/rounds", { method: "POST" }), {
      params: Promise.resolve({ id: "t1" }),
    }) as Promise<{ body: unknown; status: number }>,
  );
}

describe("POST rounds — route helper contract", () => {
  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prepareRoundGeneration).mockRejectedValue(new Error("db down"));
    const res = await callPost();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/rounds", status: 500 },
    });
  });
});
