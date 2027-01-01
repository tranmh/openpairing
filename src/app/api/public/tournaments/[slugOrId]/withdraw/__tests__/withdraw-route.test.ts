/**
 * POST /withdraw — player-initiated withdrawal. Pins the verification order
 * and statuses across the route-helper conversion: 404 tournament → 401 no
 * portal cookie → body → 404 foreign player → 409 already withdrawn. Any
 * thrown error (malformed JSON, schema failure, DB failure) answers
 * 400 apiError.invalidRequest without an admin alert.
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
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) => mockResolve(...a),
}));
const mockGetPortalEmail = vi.fn();
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: (...a: unknown[]) => mockGetPortalEmail(...a),
}));
const mockFindFirst = vi.fn();
const mockUpdate = vi.fn();
const mockLogAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...a: unknown[]) => mockLogAudit(...a),
  portalActor: (email: string) => ({ kind: "PORTAL_PLAYER", emailHash: `hash(${email})` }),
}));
const tx = {
  $queryRaw: async () => [],
  player: { findFirst: (...a: unknown[]) => mockFindFirst(...a), update: (...a: unknown[]) => mockUpdate(...a) },
  playerReport: { create: async () => ({}) },
};
vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
      update: (...a: unknown[]) => mockUpdate(...a),
    },
    // The player's running game: none.
    pairing: { findMany: async () => [] },
    boardPairing: { findMany: async () => [] },
    $transaction: async (fn: (t: unknown) => unknown) => fn(tx),
  },
}));

vi.mock("@/lib/registration/waitlist", () => ({ fillFreedPlaces: async () => undefined }));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST } from "../route";

type Res = { status: number; body: Record<string, unknown> };
const params = { params: Promise.resolve({ slugOrId: "t1" }) };
const request = (json: () => unknown) => ({ json: vi.fn(json) }) as unknown as Request;
const valid = () => request(async () => ({ playerId: "p1", reason: "ill" }));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({ id: "t1" });
  mockGetPortalEmail.mockResolvedValue("me@example.com");
  mockFindFirst.mockResolvedValue({ id: "p1", name: "Alice", active: true, withdrawnAt: null });
  mockUpdate.mockResolvedValue({});
  mockLogAudit.mockResolvedValue(undefined);
});

describe("POST /withdraw", () => {
  it("unknown tournament → 404 notFound before the cookie and body are read", async () => {
    mockResolve.mockResolvedValue(null);
    const req = valid();
    const res = (await POST(req, params)) as unknown as Res;
    expect(res).toEqual({ status: 404, body: { error: "apiError.notFound" } });
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
    expect(req.json).not.toHaveBeenCalled();
  });

  it("no portal cookie → 401 notAuthenticated before the body is read", async () => {
    mockGetPortalEmail.mockResolvedValue(null);
    const req = valid();
    const res = (await POST(req, params)) as unknown as Res;
    expect(res).toEqual({ status: 401, body: { error: "apiError.notAuthenticated" } });
    expect(req.json).not.toHaveBeenCalled();
  });

  it("malformed JSON → 400 invalidRequest", async () => {
    const res = (await POST(request(() => Promise.reject(new SyntaxError("bad"))), params)) as unknown as Res;
    expect(res).toEqual({ status: 400, body: { error: "apiError.invalidRequest" } });
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("schema failure → 400 invalidRequest without details", async () => {
    const res = (await POST(request(async () => ({ playerId: "" })), params)) as unknown as Res;
    expect(res).toEqual({ status: 400, body: { error: "apiError.invalidRequest" } });
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("player not owned by the cookie email (compared case-insensitively) → 404 playerNotFound", async () => {
    mockFindFirst.mockResolvedValue(null);
    const res = (await POST(valid(), params)) as unknown as Res;
    expect(res).toEqual({ status: 404, body: { error: "apiError.playerNotFound" } });
    expect(mockFindFirst).toHaveBeenCalledWith({
      where: { id: "p1", tournamentId: "t1", email: { equals: "me@example.com", mode: "insensitive" } },
    });
  });

  it("already withdrawn → 409 alreadyWithdrawn, no write", async () => {
    mockFindFirst.mockResolvedValue({ id: "p1", withdrawnAt: new Date() });
    const res = (await POST(valid(), params)) as unknown as Res;
    expect(res).toEqual({ status: 409, body: { error: "apiError.alreadyWithdrawn" } });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  // A portal login stays possible after the tournament finished (the
  // personal report), but withdrawing from a finished tournament is not.
  it("a COMPLETED tournament → 409 tournamentFinishedNoWithdraw, no write", async () => {
    mockResolve.mockResolvedValue({ id: "t1", status: "COMPLETED" });
    const req = valid();
    const res = (await POST(req, params)) as unknown as Res;
    expect(res).toEqual({ status: 409, body: { error: "apiError.tournamentFinishedNoWithdraw" } });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("success → { ok: true } and the withdrawal is written", async () => {
    const res = (await POST(valid(), params)) as unknown as Res;
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { withdrawnAt: expect.any(Date), withdrawnReason: "ill", active: false },
    });
  });

  it("the withdrawal takes effect on pairing (active: false) and is audited as PLAYER_WITHDRAWN", async () => {
    // `withdrawnAt` alone is never read by the pairing engines — they pair
    // every `active` player — so the portal withdrawal used to change nothing.
    await POST(valid(), params);
    const data = (mockUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.active).toBe(false);
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    const [entry, client] = mockLogAudit.mock.calls[0] as [Record<string, unknown>, unknown];
    expect(entry).toMatchObject({
      tournamentId: "t1",
      actor: { kind: "PORTAL_PLAYER", emailHash: "hash(me@example.com)" },
      type: "PLAYER_WITHDRAWN",
      entity: { type: "player", id: "p1" },
      before: { active: true },
      after: { active: false },
      meta: { name: "Alice", source: "portal" },
    });
    // PLAYER_WITHDRAWN is public-visible: the (often health-related) reason
    // stays on the Player row and never enters the audit payload.
    expect(JSON.stringify(entry)).not.toContain("ill");
    // Written in the same transaction as the update.
    expect(client).toBe(tx);
  });

  it("a DB failure → 400 invalidRequest without an admin alert (unchanged catch-all)", async () => {
    mockUpdate.mockRejectedValue(new Error("db down"));
    const res = (await POST(valid(), params)) as unknown as Res;
    expect(res).toEqual({ status: 400, body: { error: "apiError.invalidRequest" } });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
