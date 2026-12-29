/**
 * POST /description/upload after the route-helper sweep
 * (docs/plans/api-route-helpers-sweep-guide.md): the handler had no outer
 * catch, so an unexpected failure escaped to Next's default 500. It now
 * answers a JSON 500 with an admin alert keyed by the route label. The
 * conversion-failure mapping (415/413/422) is untouched.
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
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/description/convert", () => ({
  convert: vi.fn(),
  ConvertError: class ConvertError extends Error {},
  SUPPORTED_EXTENSIONS: [".docx", ".odt", ".pdf", ".rtf"],
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../upload/route";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST description/upload — route helper contract", () => {
  test("an unexpected failure → 500 internalServerError with an admin alert", async () => {
    vi.mocked(requireTournamentAccess).mockRejectedValue(new Error("db down"));
    const res = (await POST(
      new Request("http://x/api/tournaments/t1/description/upload", { method: "POST" }),
      { params: Promise.resolve({ id: "t1" }) },
    )) as unknown as { body: unknown; status: number };
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: "POST /api/tournaments/[id]/description/upload", status: 500 },
    });
  });
});
