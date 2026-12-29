import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * RISK-031 — portal email case-mismatch lockout (documented, triage needed).
 *
 * getPortalEmail() lowercases + trims the cookie email
 * (src/lib/portal-auth.ts), and the magic-link request route lowercases
 * before creating the token — but Player.email is stored VERBATIM from
 * registration (registrationFormSchema has no lowercase transform, and
 * buildApprovedPlayerData copies ctx.email through unchanged). Every
 * portal-family comparison is a case-sensitive exact match:
 *
 *   - POST /results:            player.email !== email            → 403
 *   - POST /results/confirm:    whitePlayer.email === email       → 403
 *   - POST /results/dispute:    same comparison                   → 403
 *   - GET  /portal:             where: { email, tournamentId }    → empty portal
 *
 * So a player who registered as "Alice@Web.de" receives a working magic
 * link (delivered to the lowercased address), gets a valid portal cookie,
 * and is then locked out of every action on their own games. The fix must
 * sweep the whole flow (normalize Player.email at write time or compare
 * case-insensitively everywhere) — several of those surfaces are outside
 * this batch's scope, hence RISK, not fix.
 *
 * These it.fails tests flip green when the comparisons are fixed.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/landing/loaders", () => ({
  LANDING_CACHE_TAGS: { highlights: "landing-highlights" },
}));

const mockPlayerFindUnique = vi.fn();
const mockPairingFindUnique = vi.fn();
const mockSubmissionFindUnique = vi.fn();
const mockSubmissionFindFirst = vi.fn();
const mockTransaction = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    player: {
      findUnique: (...args: unknown[]) => mockPlayerFindUnique(...args),
    },
    pairing: {
      findUnique: (...args: unknown[]) => mockPairingFindUnique(...args),
    },
    resultSubmission: {
      findUnique: (...args: unknown[]) => mockSubmissionFindUnique(...args),
      findFirst: (...args: unknown[]) => mockSubmissionFindFirst(...args),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      mockTransaction(fn),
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

vi.mock("@/lib/url/server-base-url", () => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3000"),
}));

vi.mock("@/lib/highlights/detect", () => ({
  detectHighlights: vi.fn(() => []),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));

function makeTx() {
  return {
    // The round lock (lockRoundForResultWrite): the round as committed.
    $queryRaw: vi.fn(async () => [{ status: "IN_PROGRESS" }]),
    pairing: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findMany: vi.fn(async () => []),
    },
    resultSubmission: {
      create: vi.fn(async () => ({ id: "sub-1", status: "PENDING" })),
      findFirst: vi.fn(async () => null),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    round: { update: vi.fn(), findUnique: vi.fn(async () => null) },
    player: { findUnique: vi.fn(async () => null) },
    boardPairing: { findMany: vi.fn(async () => []) },
    highlight: { create: vi.fn() },
  };
}

const params = { params: Promise.resolve({ slugOrId: "tournament-A" }) };
type RouteResponse = { status: number; body: { error?: string } };

beforeEach(() => {
  vi.clearAllMocks();
  mockTransaction.mockImplementation(async (fn) => fn(makeTx()));
  mockResolve.mockResolvedValue({
    id: "tournament-A",
    resultEntryMode: "BOTH_CONFIRM",
    publicSlug: "tournament-a",
    name: "Tournament A",
  });
  // What getPortalEmail actually returns for a player who registered with
  // "White@Example.com": the lowercased, trimmed form.
  mockGetPortalEmail.mockResolvedValue("white@example.com");
});

describe("RISK-031: mixed-case Player.email locks the player out of their portal actions", () => {
  it(
    "POST /results accepts the rightful player when Player.email was stored mixed-case",
    async () => {
      mockPlayerFindUnique.mockResolvedValue({
        id: "p-white",
        tournamentId: "tournament-A",
        email: "White@Example.com", // stored verbatim from registration
        name: "White",
      });
      mockPairingFindUnique.mockResolvedValue({
        id: "pairing-1",
        roundId: "round-1",
        whitePlayerId: "p-white",
        blackPlayerId: "p-black",
        result: "NOT_PLAYED",
        round: {
          id: "round-1",
          tournamentId: "tournament-A",
          status: "IN_PROGRESS",
          roundNumber: 1,
        },
        whitePlayer: { id: "p-white", email: "White@Example.com", name: "White" },
        blackPlayer: { id: "p-black", email: "black@example.com", name: "Black" },
      });
      mockSubmissionFindFirst.mockResolvedValue(null);

      const { POST } = await import("../route");
      const res = (await POST(
        {
          json: async () => ({
            pairingId: "pairing-1",
            claimedResult: "WHITE_WIN",
            playerId: "p-white",
          }),
        } as unknown as Request,
        params,
      )) as unknown as RouteResponse;

      // Today: 403 playerNotLinkedToEmail — the player cannot submit the
      // result of their own game.
      expect(res.status).toBe(201);
    },
  );

  it(
    "POST /results/confirm recognizes the opponent when their Player.email was stored mixed-case",
    async () => {
      mockSubmissionFindUnique.mockResolvedValue({
        id: "sub-1",
        pairingId: "pairing-1",
        status: "PENDING",
        claimedResult: "DRAW",
        submittedByEmail: "black@example.com",
        pairing: {
          id: "pairing-1",
          roundId: "round-1",
          whitePlayerId: "p-white",
          blackPlayerId: "p-black",
          result: "NOT_PLAYED",
          whitePlayer: { id: "p-white", email: "White@Example.com" },
          blackPlayer: { id: "p-black", email: "black@example.com" },
          round: {
            id: "round-1",
            tournamentId: "tournament-A",
            status: "IN_PROGRESS",
          },
        },
      });

      const { POST } = await import("../confirm/route");
      const res = (await POST(
        { json: async () => ({ resultSubmissionId: "sub-1" }) } as unknown as Request,
        params,
      )) as unknown as RouteResponse;

      // Today: 403 notPartOfGame for the game's own white player.
      expect(res.status).toBe(200);
    },
  );

  it("POST /results/dispute recognizes the opponent when their Player.email was stored mixed-case", async () => {
    mockSubmissionFindUnique.mockResolvedValue({
      id: "sub-1",
      pairingId: "pairing-1",
      status: "PENDING",
      claimedResult: "DRAW",
      submittedByEmail: "black@example.com",
      pairing: {
        whitePlayer: { email: "White@Example.com" },
        blackPlayer: { email: "black@example.com" },
        round: { tournamentId: "tournament-A" },
      },
    });
    const { POST } = await import("../dispute/route");
    const res = (await POST(
      { json: async () => ({ resultSubmissionId: "sub-1" }) } as unknown as Request,
      params,
    )) as unknown as RouteResponse;
    expect(res.status).toBe(200);
  });

  it("POST /results/confirm: the submitter's own address in another casing is still their own submission", async () => {
    mockSubmissionFindUnique.mockResolvedValue({
      id: "sub-1",
      pairingId: "pairing-1",
      status: "PENDING",
      claimedResult: "DRAW",
      submittedByEmail: "WHITE@example.com",
      pairing: {
        id: "pairing-1",
        roundId: "round-1",
        whitePlayerId: "p-white",
        blackPlayerId: "p-black",
        result: "NOT_PLAYED",
        whitePlayer: { id: "p-white", email: "White@Example.com" },
        blackPlayer: { id: "p-black", email: "black@example.com" },
        round: { id: "round-1", tournamentId: "tournament-A", status: "IN_PROGRESS" },
      },
    });
    const { POST } = await import("../confirm/route");
    const res = (await POST(
      { json: async () => ({ resultSubmissionId: "sub-1" }) } as unknown as Request,
      params,
    )) as unknown as RouteResponse;
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("cannotConfirmOwnSubmission");
  });
});
