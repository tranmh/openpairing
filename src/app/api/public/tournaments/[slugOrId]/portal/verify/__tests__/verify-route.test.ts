/**
 * GET /portal/verify had NO tests. It is the security-critical half of the
 * magic-link flow: it consumes the emailed token, sets the portal cookie,
 * and redirects. Matrix: missing token / unknown tournament / invalid or
 * expired token / cross-tournament token replay / success redirect to the
 * canonical base URL.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRedirect = vi.fn((url: URL) => ({
  status: 307,
  redirectedTo: url.toString(),
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
    redirect: (url: URL) => mockRedirect(url),
  },
}));

const mockVerifyAndSetCookie = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  verifyAndSetCookie: (...args: unknown[]) => mockVerifyAndSetCookie(...args),
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "https://openpairing.example"),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    publicSlug: "open-a",
  });
  mockVerifyAndSetCookie.mockResolvedValue({
    email: "alice@web.de",
    tournamentId: "tournament-A",
  });
});

async function callGet(query: string) {
  const { GET } = await import("../route");
  return (await GET(
    {
      url: `https://openpairing.example/api/public/tournaments/open-a/portal/verify${query}`,
    } as unknown as Request,
    { params: Promise.resolve({ slugOrId: "open-a" }) },
  )) as unknown as {
    status: number;
    body?: { error?: string };
    redirectedTo?: string;
  };
}

describe("GET /portal/verify", () => {
  it("400s missingToken without touching the token store", async () => {
    const res = await callGet("");

    expect(res.status).toBe(400);
    expect(res.body?.error).toBe("missingToken");
    expect(mockVerifyAndSetCookie).not.toHaveBeenCalled();
  });

  it("404s for an unknown tournament BEFORE consuming the token", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callGet("?token=tok-1");

    expect(res.status).toBe(404);
    // The single-use token must not be burned on a bad URL.
    expect(mockVerifyAndSetCookie).not.toHaveBeenCalled();
  });

  it("401s invalidOrExpiredToken when verification fails (no cookie set)", async () => {
    mockVerifyAndSetCookie.mockResolvedValue(null);

    const res = await callGet("?token=expired-tok");

    expect(res.status).toBe(401);
    expect(res.body?.error).toBe("invalidOrExpiredToken");
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("403s tokenTournamentMismatch when a valid token for tournament B is replayed on tournament A", async () => {
    mockVerifyAndSetCookie.mockResolvedValue({
      email: "alice@web.de",
      tournamentId: "tournament-B",
    });

    const res = await callGet("?token=tok-for-B");

    expect(res.status).toBe(403);
    expect(res.body?.error).toBe("tokenTournamentMismatch");
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("redirects to the portal page on the canonical base URL on success", async () => {
    const res = await callGet("?token=tok-1");

    expect(mockVerifyAndSetCookie).toHaveBeenCalledWith("tok-1");
    expect(res.redirectedTo).toBe(
      "https://openpairing.example/public/tournaments/open-a/portal",
    );
  });

  it("uses the tournament id in the redirect when there is no publicSlug", async () => {
    mockResolve.mockResolvedValue({ id: "tournament-A", publicSlug: null });

    const res = await callGet("?token=tok-1");

    expect(res.redirectedTo).toBe(
      "https://openpairing.example/public/tournaments/tournament-A/portal",
    );
  });
});
