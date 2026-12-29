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
// Spies: nothing on this route may mint a signed check-in URL or QR code.
vi.mock("@/lib/qr", () => ({
  generateCheckInSignature: vi.fn(),
  generateCheckInUrl: vi.fn(),
  generateQRCodeSVG: vi.fn(),
  generateQRCodeDataURL: vi.fn(),
  verifyCheckInSignature: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findUnique: vi.fn(),
    },
    checkIn: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail } from "@/lib/portal-auth";
import * as qr from "@/lib/qr";

const mockResolve = vi.mocked(resolvePublicTournamentForApi);
const mockPortalEmail = vi.mocked(getPortalEmail);
const mockFindPlayer = vi.mocked(db.player.findUnique);
const mockFindCheckIn = vi.mocked(db.checkIn.findUnique);
const mockCreateCheckIn = vi.mocked(db.checkIn.create);

const tournament = {
  id: "t1",
  publicSlug: "open-2026",
  checkInEnabled: true,
} as never;

const player = {
  id: "p1",
  tournamentId: "t1",
  email: "alice@example.com",
} as never;

function makeRequest(body: unknown): Request {
  return {
    json: () => Promise.resolve(body),
  } as Request;
}

const params = Promise.resolve({ slugOrId: "open-2026" });

async function callPost(body: unknown) {
  const { POST } = await import("../route");
  return POST(makeRequest(body), { params }) as Promise<{
    body: { error?: string };
    status: number;
  }>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue(tournament);
  mockPortalEmail.mockResolvedValue("alice@example.com");
  mockFindPlayer.mockResolvedValue(player);
  mockFindCheckIn.mockResolvedValue(null);
  mockCreateCheckIn.mockResolvedValue({
    id: "c1",
    playerId: "p1",
    tournamentId: "t1",
    method: "MAGIC_LINK",
  } as never);
});

describe("POST /check-in — behavior", () => {
  it("creates a check-in for the authenticated player (201)", async () => {
    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(201);
    expect(mockCreateCheckIn).toHaveBeenCalledWith({
      data: {
        playerId: "p1",
        tournamentId: "t1",
        method: "MAGIC_LINK",
      },
    });
  });

  it("409s via the friendly pre-check when already checked in", async () => {
    mockFindCheckIn.mockResolvedValue({ id: "c1", playerId: "p1" } as never);

    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "alreadyCheckedIn" });
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });

  it("409s (not 500) when two concurrent taps race past the pre-check (P2002)", async () => {
    // BUG B: findUnique → create is not atomic. Two concurrent taps both
    // pass the pre-check; the loser's create rejects with Prisma P2002 on
    // the playerId @unique column. That must surface as the same 409 the
    // pre-check gives — never a generic 500 — and must not overwrite the
    // winner's check-in record (method/timestamp).
    mockFindCheckIn.mockResolvedValue(null);
    mockCreateCheckIn.mockRejectedValue({ code: "P2002" });

    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "alreadyCheckedIn" });
  });

  it("still 500s on non-P2002 database errors", async () => {
    mockCreateCheckIn.mockRejectedValue(new Error("connection lost"));

    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "internalServerError" });
  });

  it("403s when the player is not linked to the portal email", async () => {
    mockFindPlayer.mockResolvedValue({
      id: "p1",
      tournamentId: "t1",
      email: "bob@example.com",
    } as never);

    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "playerNotLinkedToEmail" });
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });
});

describe("check-in route — legacy QR GET removed", () => {
  // Security bug: the legacy GET handler took `playerId` from the query
  // string and returned a QR SVG embedding a VALID HMAC signature without
  // portal authentication, ownership check, or even a tournament-membership
  // check. Anyone could fetch a signed QR for any playerId and check that
  // player in via the qr-scan endpoint.
  //
  // The hardened sibling route at check-in/qr/route.ts (portal cookie via
  // getPortalEmail(tournament.id) + tournament-membership + ownership)
  // fully supersedes it. Caller audit (src/ + e2e/):
  // - src/components/public/portal-check-in.tsx → POST /check-in and
  //   GET /check-in/qr?playerId=... only
  // - e2e drivers + specs → POST /check-in, GET /check-in/qr,
  //   GET /check-in/qr-scan only
  // No caller uses GET /check-in, so the handler is removed entirely.
  it("exports POST only — no GET handler", async () => {
    const mod = await import("../route");
    expect(Object.keys(mod).sort()).toEqual(["POST"]);
    expect((mod as Record<string, unknown>).GET).toBeUndefined();
  });

  it("generates no signed check-in URL or QR code, and answers no signature", async () => {
    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(201);
    for (const fn of Object.values(qr)) expect(fn).not.toHaveBeenCalled();
    expect(JSON.stringify(res.body)).not.toMatch(/sig|svg/i);
  });

  it("POST rejects when check-in is disabled, before any check-in", async () => {
    mockResolve.mockResolvedValue({ id: "t1", publicSlug: "open-2026", checkInEnabled: false } as never);
    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "checkInNotEnabled" });
    expect(mockCreateCheckIn).not.toHaveBeenCalled();
  });

  it("POST requires the portal cookie scoped to the resolved tournament", async () => {
    await callPost({ playerId: "p1" });
    expect(mockPortalEmail).toHaveBeenCalledWith("t1");

    mockPortalEmail.mockResolvedValue(null);
    const res = await callPost({ playerId: "p1" });
    expect(res.status).toBe(401);
    expect(mockCreateCheckIn).toHaveBeenCalledTimes(1);
  });
});
