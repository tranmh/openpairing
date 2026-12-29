import { describe, it, expect, vi, beforeEach } from "vitest";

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

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  portalActor: vi.fn(() => ({ kind: "PORTAL", emailHash: "x" })),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    resultEntryMode: "BOTH_CONFIRM",
  });
  mockGetPortalEmail.mockResolvedValue("opponent@example.com");
});

function submission(tournamentId = "tournament-A") {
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
      round: { tournamentId },
    },
  };
}

function fakeRequest(body: object): Request {
  return { json: async () => body } as unknown as Request;
}

async function callRoute() {
  const { POST } = await import("../route");
  return (await POST(fakeRequest({ resultSubmissionId: "sub-1" }), {
    params: Promise.resolve({ slugOrId: "tournament-A" }),
  })) as unknown as { status: number; body: { error?: string } };
}

describe("POST /results/dispute — tournament scoping (Bug 1)", () => {
  it("404s when the submission's pairing belongs to a different tournament", async () => {
    // Cross-tournament IDOR: the portal cookie + BOTH_CONFIRM check run
    // against tournament A from the URL, but the disputed submission lives
    // in tournament B.
    mockFindUnique.mockResolvedValue(submission("tournament-B"));

    const res = await callRoute();

    expect(res.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("accepts a submission belonging to the resolved tournament", async () => {
    mockFindUnique.mockResolvedValue(submission("tournament-A"));
    mockUpdate.mockResolvedValue({ count: 1 });

    const res = await callRoute();

    expect(res.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });
});
