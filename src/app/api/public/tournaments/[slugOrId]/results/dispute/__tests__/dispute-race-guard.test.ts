import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * RISK-032 — dispute status write is not race-guarded (documented, triage
 * needed).
 *
 * The submit and confirm routes both converted their check-then-write
 * sequences into conditional writes ("the in-tx guards are the authoritative
 * ones"): confirm flips PENDING→CONFIRMED via
 * `updateMany({ where: { id, status: "PENDING" } })` and 409s on count 0.
 * The dispute route kept a plain unconditional
 * `db.resultSubmission.update({ where: { id } , data: { status: "DISPUTED" } })`
 * after its friendly pre-check — so a dispute racing a concurrent confirm
 * (or arbiter decision) can overwrite CONFIRMED/APPROVED with DISPUTED after
 * the pairing result was already written, violating the route's own 409
 * policy for processed submissions and logging a false
 * PENDING→DISPUTED audit transition.
 *
 * Fix (G1 audit of the public dispute routes): conditional updateMany on
 * status PENDING, count 0 → 409 submissionAlreadyProcessed (matching the
 * sibling routes). A single conditional UPDATE re-evaluates its WHERE on the
 * committed row after waiting for a concurrent writer, so no round lock is
 * needed. The test simulates exactly the lost race.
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
const mockUpdateMany = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    resultSubmission: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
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
  // The pre-check still sees a PENDING submission…
  mockFindUnique.mockResolvedValue({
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
  });
  // …but by write time a concurrent confirm already flipped it: the
  // unconditional update "succeeds" (Prisma matches on id alone), while a
  // conditional PENDING-scoped write would report count 0.
  mockUpdate.mockResolvedValue({ id: "sub-1", status: "DISPUTED" });
  mockUpdateMany.mockResolvedValue({ count: 0 });
});

async function post() {
  const { POST } = await import("../route");
  return (await POST(
    { json: async () => ({ resultSubmissionId: "sub-1" }) } as unknown as Request,
    { params: Promise.resolve({ slugOrId: "tournament-A" }) },
  )) as unknown as { status: number; body: { error?: string } };
}

describe("RISK-032: dispute must not overwrite a concurrently processed submission", () => {
  it("409s submissionAlreadyProcessed when the PENDING→DISPUTED flip loses the race", async () => {
    const res = await post();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("submissionAlreadyProcessed");
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: "sub-1", status: "PENDING" },
      data: { status: "DISPUTED" },
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockLogAudit).not.toHaveBeenCalled();
  });
});
