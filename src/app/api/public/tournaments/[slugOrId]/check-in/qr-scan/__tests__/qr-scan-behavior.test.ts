/**
 * Behavioral layer for GET /qr-scan — the sibling qr-scan-route.test.ts
 * covers XSS escaping plus source-grep pins; this suite drives the actual
 * guard ladder (resolve → checkInEnabled → params → HMAC → player scoping)
 * and the idempotent-replay contract of the upsert.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...args: unknown[]) => mockResolve(...args),
}));

const mockVerifySig = vi.fn();
vi.mock("@/lib/qr", () => ({
  verifyCheckInSignature: (...args: unknown[]) => mockVerifySig(...args),
}));

const mockFindPlayer = vi.fn();
const mockUpsertCheckIn = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: (...a: unknown[]) => mockFindPlayer(...a) },
    checkIn: { upsert: (...a: unknown[]) => mockUpsertCheckIn(...a) },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "t1",
    name: "Open 2026",
    checkInEnabled: true,
  });
  mockVerifySig.mockReturnValue(true);
  mockFindPlayer.mockResolvedValue({
    id: "p1",
    tournamentId: "t1",
    name: "Alice",
  });
  mockUpsertCheckIn.mockResolvedValue({});
});

async function callGet(query: string) {
  const { GET } = await import("../route");
  const res = (await GET(
    new Request(
      `https://example.test/api/public/tournaments/open-2026/check-in/qr-scan${query}`,
    ),
    { params: Promise.resolve({ slugOrId: "open-2026" }) },
  )) as Response & { status: number; body?: { error?: string } };
  return res;
}

async function jsonBody(res: Response) {
  return JSON.parse(await res.text()) as { error?: string };
}

describe("GET /qr-scan — guard ladder (behavioral)", () => {
  it("404s for an unknown tournament", async () => {
    mockResolve.mockResolvedValue(null);

    const res = await callGet("?playerId=p1&sig=s");

    expect(res.status).toBe(404);
    expect(mockUpsertCheckIn).not.toHaveBeenCalled();
  });

  it("403s when check-in is disabled — BEFORE signature verification", async () => {
    mockResolve.mockResolvedValue({
      id: "t1",
      name: "Open 2026",
      checkInEnabled: false,
    });

    const res = await callGet("?playerId=p1&sig=s");

    expect(res.status).toBe(403);
    expect((await jsonBody(res)).error).toBe("checkInNotEnabled");
    expect(mockVerifySig).not.toHaveBeenCalled();
    expect(mockUpsertCheckIn).not.toHaveBeenCalled();
  });

  it("400s when playerId or sig is missing", async () => {
    for (const q of ["", "?playerId=p1", "?sig=s"]) {
      const res = await callGet(q);
      expect(res.status).toBe(400);
      expect((await jsonBody(res)).error).toBe("missingParameters");
    }
    expect(mockUpsertCheckIn).not.toHaveBeenCalled();
  });

  it("verifies the HMAC over (playerId, RESOLVED tournament id) so a QR cannot be replayed cross-tournament", async () => {
    await callGet("?playerId=p1&sig=sig-abc");

    expect(mockVerifySig).toHaveBeenCalledWith("p1", "t1", "sig-abc");
  });

  it("403s invalidQrCode on a bad signature — no player lookup, no check-in", async () => {
    mockVerifySig.mockReturnValue(false);

    const res = await callGet("?playerId=p1&sig=forged");

    expect(res.status).toBe(403);
    expect((await jsonBody(res)).error).toBe("invalidQrCode");
    expect(mockFindPlayer).not.toHaveBeenCalled();
    expect(mockUpsertCheckIn).not.toHaveBeenCalled();
  });

  it("404s when the (validly signed) player no longer exists or moved tournaments", async () => {
    mockFindPlayer.mockResolvedValue(null);
    let res = await callGet("?playerId=p1&sig=s");
    expect(res.status).toBe(404);

    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "OTHER",
      name: "Alice",
    });
    res = await callGet("?playerId=p1&sig=s");
    expect(res.status).toBe(404);
    expect(mockUpsertCheckIn).not.toHaveBeenCalled();
  });

  it("replaying the same QR is idempotent: upsert with update:{} never overwrites the first check-in", async () => {
    const res = await callGet("?playerId=p1&sig=s");

    expect(res.status).toBe(200);
    expect(mockUpsertCheckIn).toHaveBeenCalledWith({
      where: { playerId: "p1" },
      create: {
        playerId: "p1",
        tournamentId: "t1",
        method: "QR_SCAN",
      },
      update: {},
    });
    // Success page is HTML for the scanner device, not the JSON envelope.
    expect(res.headers.get("Content-Type")).toBe("text/html");
    expect(await res.text()).toContain("Alice");
  });
});
