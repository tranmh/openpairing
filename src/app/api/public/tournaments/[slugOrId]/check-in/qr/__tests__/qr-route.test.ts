/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(() => (key: string) => key),
}));
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(),
}));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findUnique: vi.fn(),
    },
  },
}));
vi.mock("@/lib/qr", () => ({
  generateCheckInUrl: vi.fn(() => "https://example.test/check-in-url"),
  generateQRCodeSVG: vi.fn(async () => "<svg>qr</svg>"),
}));
vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "https://example.test"),
}));

import { db } from "@/lib/db";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail } from "@/lib/portal-auth";
import { generateCheckInUrl } from "@/lib/qr";

const mockResolve = vi.mocked(resolvePublicTournamentForApi);
const mockPortalEmail = vi.mocked(getPortalEmail);
const mockFindPlayer = vi.mocked(db.player.findUnique);

const tournament = {
  id: "t1",
  publicSlug: "open-2026",
  checkInEnabled: true,
} as never;

function makeRequest(playerId: string): Request {
  return {
    url: `https://example.test/api/public/tournaments/open-2026/check-in/qr?playerId=${playerId}`,
  } as Request;
}

const params = Promise.resolve({ slugOrId: "open-2026" });

async function callGet(playerId: string) {
  const { GET } = await import("../route");
  return GET(makeRequest(playerId), { params }) as Promise<{
    body: { svg?: string; error?: string };
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(tournament);
  mockPortalEmail.mockResolvedValue("alice@example.com");
});

describe("GET /check-in/qr — behavior", () => {
  it("serves the QR to a registration-linked player (registration.email match)", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: null,
      registration: { email: "alice@example.com" },
    } as never);

    const res = await callGet("p1");
    expect(res.status).toBe(200);
    expect(res.body.svg).toBe("<svg>qr</svg>");
  });

  it("serves the QR to an arbiter-added player (player.email match, no registration)", async () => {
    // BUG A: players added directly by the arbiter (or imported) have no
    // Registration row, only player.email. The POST /check-in handler
    // authorizes them via player.email; the QR route must accept the same
    // identity instead of always 404ing.
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "alice@example.com",
      registration: null,
    } as never);

    const res = await callGet("p1");
    expect(res.status).toBe(200);
    expect(res.body.svg).toBe("<svg>qr</svg>");
  });

  it("serves the QR to a player whose stored email differs only in case", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "Alice@Example.com",
      registration: { email: "Alice@Example.com" },
    } as never);
    const res = await callGet("p1");
    expect(res.status).toBe(200);
  });

  it("404s when neither player.email nor registration.email matches the portal email", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p2",
      tournamentId: "t1",
      email: "bob@example.com",
      registration: { email: "bob@example.com" },
    } as never);

    const res = await callGet("p2");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
  });

  it("404s for an arbiter-added player whose email does not match (no registration)", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p2",
      tournamentId: "t1",
      email: "bob@example.com",
      registration: null,
    } as never);

    const res = await callGet("p2");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
  });

  it("404s for a player with neither email nor registration", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p3",
      tournamentId: "t1",
      email: null,
      registration: null,
    } as never);

    const res = await callGet("p3");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
  });

  it("404s when the player belongs to a different tournament (cross-tournament)", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "other-tournament",
      email: "alice@example.com",
      registration: { email: "alice@example.com" },
    } as never);

    const res = await callGet("p1");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
  });

  it("404s when the player does not exist", async () => {
    mockFindPlayer.mockResolvedValue(null);

    const res = await callGet("missing");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "playerNotFound" });
  });

  it("401s when there is no portal session", async () => {
    mockPortalEmail.mockResolvedValue(null);

    const res = await callGet("p1");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "notAuthenticated" });
  });
});

describe("check-in QR route — portal scope and response shape", () => {
  it("reads the portal cookie of the RESOLVED tournament id (not the slug, not without args)", async () => {
    // Bug: getPortalEmail() was called without the required tournamentId,
    // causing 401 because the per-tournament cookie could not be found.
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "alice@example.com",
      registration: null,
    } as never);
    await callGet("p1");
    expect(mockPortalEmail).toHaveBeenCalledTimes(1);
    expect(mockPortalEmail).toHaveBeenCalledWith("t1");
  });

  it("answers exactly { svg } for a check-in URL bound to the slug and the tournament id", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "alice@example.com",
      registration: null,
    } as never);
    const res = await callGet("p1");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ svg: "<svg>qr</svg>" });
    expect(generateCheckInUrl).toHaveBeenCalledWith("https://example.test", "open-2026", "p1", "t1");
  });
});
