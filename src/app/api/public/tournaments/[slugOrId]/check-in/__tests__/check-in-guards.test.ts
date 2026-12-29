/**
 * Gate-ladder fill-in for POST /check-in — the sibling check-in-route.test.ts
 * owns the P2002 race + ownership basics; this suite pins the outer gates
 * in order (resolve → checkInEnabled → portal cookie → body parse →
 * player scoping) and the cross-tournament IDOR case.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockFindPlayer = vi.fn();
const mockFindCheckIn = vi.fn();
const mockCreateCheckIn = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: (...a: unknown[]) => mockFindPlayer(...a) },
    checkIn: {
      findUnique: (...a: unknown[]) => mockFindCheckIn(...a),
      create: (...a: unknown[]) => mockCreateCheckIn(...a),
    },
  },
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...args: unknown[]) => mockGetPortalEmail(...args),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "t1",
    publicSlug: "open-2026",
    checkInEnabled: true,
  });
  mockGetPortalEmail.mockResolvedValue("alice@example.com");
  mockFindPlayer.mockResolvedValue({
    id: "p1",
    tournamentId: "t1",
    email: "alice@example.com",
  });
  mockFindCheckIn.mockResolvedValue(null);
  mockCreateCheckIn.mockResolvedValue({
    id: "c1",
    playerId: "p1",
    tournamentId: "t1",
    method: "MAGIC_LINK",
  });
});

async function callPost(body: unknown) {
  const { POST } = await import("../route");
  return (await POST({ json: async () => body } as unknown as Request, {
    params: Promise.resolve({ slugOrId: "open-2026" }),
  })) as unknown as { status: number; body: { error?: string } };
}

describe("POST /check-in — gate ladder", () => {
  it("404s for an unknown tournament before the portal cookie is read", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callPost({ playerId: "p1" });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("tournamentNotFound");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
  });

  it("403s checkInNotEnabled before the cookie is read (behavioral, not source-grep)", async () => {
    mockResolve.mockResolvedValue({
      id: "t1",
      publicSlug: "open-2026",
      checkInEnabled: false,
    });

    const res = await callPost({ playerId: "p1" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("checkInNotEnabled");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });

  it("401s without a portal cookie before any player lookup", async () => {
    mockGetPortalEmail.mockResolvedValue(null);

    const res = await callPost({ playerId: "p1" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockFindPlayer).not.toHaveBeenCalled();
  });

  it("400s invalidData for schema garbage (missing / empty playerId)", async () => {
    for (const body of [{}, { playerId: "" }, { playerId: 42 }]) {
      const res = await callPost(body);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalidData");
    }
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });

  it("403s for a cross-tournament playerId (IDOR) even when the email matches", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "OTHER",
      email: "alice@example.com",
    });

    const res = await callPost({ playerId: "p1" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("playerNotLinkedToEmail");
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });

  it("403s for an unknown playerId (same opaque error as the email mismatch)", async () => {
    mockFindPlayer.mockResolvedValue(null);

    const res = await callPost({ playerId: "ghost" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("playerNotLinkedToEmail");
  });
});

// The portal stays open after the end (personal reports); check-in does not.
describe("POST /check-in — a finished tournament", () => {
  it("answers 409 tournamentFinishedNoCheckIn and writes nothing", async () => {
    mockResolve.mockResolvedValue({ id: "t1", publicSlug: "open-2026", checkInEnabled: true, status: "COMPLETED" });
    const res = await callPost({ playerId: "p1" });
    expect(res).toEqual({ status: 409, body: { error: "tournamentFinishedNoCheckIn" } });
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });
});
