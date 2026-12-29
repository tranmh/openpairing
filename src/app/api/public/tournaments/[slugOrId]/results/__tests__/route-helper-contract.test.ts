/**
 * Portal result routes (submit, confirm, dispute) — approved error-contract
 * change of the route-helper sweep (docs/plans/api-route-helpers-sweep-guide.md):
 * an unexpected failure answers the same 500 common.internalServerError, now
 * through the admin-alerting errorResponse. The in-transaction race guard
 * keeps its 409 without an alert.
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
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
vi.mock("@/lib/notify/notify-admin", () => ({
  notifyAdmin: vi.fn(async () => undefined),
}));

const mockResolve = vi.fn();
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: (...a: unknown[]) => mockResolve(...a),
}));
vi.mock("@/lib/portal-auth", () => ({
  getPortalEmail: vi.fn(async () => "black@example.com"),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), portalActor: vi.fn() }));
vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));
vi.mock("@/lib/landing/loaders", () => ({ LANDING_CACHE_TAGS: { highlights: "h" } }));
vi.mock("@/lib/highlights/detect", () => ({ detectHighlights: vi.fn(() => []) }));

const mockPlayerFindUnique = vi.fn();
const mockSubmissionFindUnique = vi.fn();
const mockTransaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { findUnique: (...a: unknown[]) => mockPlayerFindUnique(...a) },
    resultSubmission: { findUnique: (...a: unknown[]) => mockSubmissionFindUnique(...a) },
    $transaction: (...a: unknown[]) => mockTransaction(...a),
  },
}));

import { notifyAdmin } from "@/lib/notify/notify-admin";
import { POST as submitPOST } from "../route";
import { POST as confirmPOST } from "../confirm/route";
import { POST as disputePOST } from "../dispute/route";

type Res = { status: number; body: Record<string, unknown> };
const params = { params: Promise.resolve({ slugOrId: "t1" }) };
const request = (body: unknown) => ({ json: async () => body }) as unknown as Request;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockResolve.mockResolvedValue({ id: "t1", resultEntryMode: "BOTH_CONFIRM" });
});

const cases = [
  {
    name: "POST /results",
    handler: submitPOST,
    body: { pairingId: "p1", claimedResult: "DRAW", playerId: "pl1" },
    fail: () => mockPlayerFindUnique.mockRejectedValue(new Error("db down")),
    label: "POST /api/public/tournaments/[slugOrId]/results",
  },
  {
    name: "POST /results/confirm",
    handler: confirmPOST,
    body: { resultSubmissionId: "s1" },
    fail: () => mockSubmissionFindUnique.mockRejectedValue(new Error("db down")),
    label: "POST /api/public/tournaments/[slugOrId]/results/confirm",
  },
  {
    name: "POST /results/dispute",
    handler: disputePOST,
    body: { resultSubmissionId: "s1" },
    fail: () => mockSubmissionFindUnique.mockRejectedValue(new Error("db down")),
    label: "POST /api/public/tournaments/[slugOrId]/results/dispute",
  },
];

describe.each(cases)("$name error contract", ({ handler, body, fail, label }) => {
  it("an unexpected failure → 500 common.internalServerError with an admin alert", async () => {
    fail();
    const res = (await handler(request(body), params)) as unknown as Res;
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "common.internalServerError" });
    expect(vi.mocked(notifyAdmin).mock.calls[0][0]).toMatchObject({
      context: { route: label, status: 500 },
    });
  });

  it("an invalid body → 400 apiError.invalidData without details or alert", async () => {
    const res = (await handler(request({}), params)) as unknown as Res;
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "apiError.invalidData" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});

describe("POST /results/confirm race guard", () => {
  it("a lost in-transaction race → 409 submissionAlreadyProcessed without an alert", async () => {
    mockSubmissionFindUnique.mockResolvedValue({
      id: "s1",
      status: "PENDING",
      submittedByEmail: "white@example.com",
      pairingId: "p1",
      claimedResult: "DRAW",
      pairing: {
        result: "NOT_PLAYED",
        roundId: "r1",
        whitePlayer: { id: "w", email: "white@example.com" },
        blackPlayer: { id: "b", email: "black@example.com" },
        round: { id: "r1", tournamentId: "t1", status: "IN_PROGRESS" },
      },
    });
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({ $queryRaw: async () => [{ status: "IN_PROGRESS" }], resultSubmission: { updateMany: async () => ({ count: 0 }) } }),
    );
    const res = (await confirmPOST(request({ resultSubmissionId: "s1" }), params)) as unknown as Res;
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "apiError.submissionAlreadyProcessed" });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });
});
