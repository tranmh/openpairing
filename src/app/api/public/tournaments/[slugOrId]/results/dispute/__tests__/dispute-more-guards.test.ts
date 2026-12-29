import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Completes the guard matrix for POST /results/dispute beyond the sibling
 * dispute-guards suite (tournament scoping): mode gate, portal auth,
 * submission state machine, opponent-only dispute, body validation and the
 * success contract (status flip + DISPUTE_OPENED audit event).
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

const mockFindUnique = vi.fn();
const mockUpdate = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    resultSubmission: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      updateMany: (...args: unknown[]) => mockUpdate(...args),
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

const mockLogAudit = vi.fn();
vi.mock("@/lib/audit", () => ({
  logAudit: (...args: unknown[]) => mockLogAudit(...args),
  portalActor: vi.fn((email: string) => ({ kind: "PORTAL", email })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function submission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    pairingId: "pairing-1",
    status: "PENDING",
    claimedResult: "WHITE_WIN",
    submittedByEmail: "submitter@example.com",
    pairing: {
      id: "pairing-1",
      whitePlayer: { email: "submitter@example.com" },
      blackPlayer: { email: "opponent@example.com" },
      round: { tournamentId: "tournament-A" },
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    resultEntryMode: "BOTH_CONFIRM",
  });
  mockGetPortalEmail.mockResolvedValue("opponent@example.com");
  mockFindUnique.mockResolvedValue(submission());
  mockUpdate.mockResolvedValue({ count: 1 });
});

function req(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

const params = { params: Promise.resolve({ slugOrId: "tournament-A" }) };

type RouteResponse = {
  status: number;
  body: { error?: string; status?: string };
};

async function post(body: object = { resultSubmissionId: "sub-1" }) {
  const { POST } = await import("../route");
  return (await POST(req(body), params)) as unknown as RouteResponse;
}

describe("POST /results/dispute — mode & auth gates", () => {
  it("404s for an unknown tournament", async () => {
    mockResolve.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("tournamentNotFound");
    expect(mockGetPortalEmail).not.toHaveBeenCalled();
  });

  it.each(["DIRECT_SUBMIT", "ARBITER_APPROVE"])(
    "400s disputeOnlyBothConfirm in %s mode, before the portal cookie is read",
    async (resultEntryMode) => {
      mockResolve.mockResolvedValue({ id: "tournament-A", resultEntryMode });
      const res = await post();
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("disputeOnlyBothConfirm");
      expect(mockGetPortalEmail).not.toHaveBeenCalled();
    },
  );

  it("401s without a portal cookie", async () => {
    mockGetPortalEmail.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("notAuthenticated");
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("400s invalidData for a body without resultSubmissionId", async () => {
    const res = await post({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("invalidData");
    expect(mockFindUnique).not.toHaveBeenCalled();
  });
});

describe("POST /results/dispute — submission state machine", () => {
  it("404s when the submission does not exist", async () => {
    mockFindUnique.mockResolvedValue(null);
    const res = await post();
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("submissionNotFound");
  });

  it.each(["CONFIRMED", "DISPUTED", "APPROVED"])(
    "409s submissionAlreadyProcessed for a %s submission",
    async (status) => {
      mockFindUnique.mockResolvedValue(submission({ status }));
      const res = await post();
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("submissionAlreadyProcessed");
      expect(mockUpdate).not.toHaveBeenCalled();
    },
  );

  it("403s notPartOfGame when the portal email is a third party", async () => {
    mockGetPortalEmail.mockResolvedValue("stranger@example.com");
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("notPartOfGame");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("403s cannotDisputeOwnSubmission when the submitter disputes themselves", async () => {
    mockGetPortalEmail.mockResolvedValue("submitter@example.com");
    const res = await post();
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("cannotDisputeOwnSubmission");
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("POST /results/dispute — success contract", () => {
  it("flips the submission to DISPUTED and audits DISPUTE_OPENED", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "DISPUTED" });
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "sub-1", status: "PENDING" },
      data: { status: "DISPUTED" },
    });
    expect(mockLogAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tournamentId: "tournament-A",
        type: "DISPUTE_OPENED",
        entity: { type: "resultSubmission", id: "sub-1" },
        before: { status: "PENDING" },
        after: { status: "DISPUTED" },
      }),
    );
  });

  it("lets the white player dispute a submission the black player made", async () => {
    mockFindUnique.mockResolvedValue(
      submission({ submittedByEmail: "opponent@example.com" }),
    );
    mockGetPortalEmail.mockResolvedValue("submitter@example.com");
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("DISPUTED");
  });
});
