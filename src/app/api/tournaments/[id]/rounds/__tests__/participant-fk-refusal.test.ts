import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST /rounds — a participant row deleted while the round was generated.
 *
 * A player DELETE that committed after generation read its engine input
 * makes the generation's pairing insert fail its foreign key (the insert
 * waited on the delete's player-row lock, then found the row gone). That is
 * not a server fault: the player list changed while the round was being
 * generated, the transaction rolled back, and the arbiter only has to
 * generate again → 409 participantsChangedDuringGeneration with the code of
 * markStageActive's participant refusal, not the admin-alerting 500. Only
 * the player FKs of Pairing / BoardPairing, the team FKs of TeamPairing, the
 * player / team FKs of StageSlot (round-robin round 1 freezes its roster)
 * and the stage / tournament FKs of the Round (a backup restore replaces
 * the stages, a tournament DELETE removes everything) map; any other FK
 * violation is still a 500. Every mapped violation is logged.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/pairing/round-generation/prelude", () => ({
  prepareRoundGeneration: vi.fn(async () => ({
    ctx: { stageSystem: "SWISS", isPlayoffRoundRobin: false, isKnockout: false, isPlacement: false, startingOrderOverride: null },
  })),
  readOptionalJson: vi.fn(async () => commitBody),
}));
// Since the plan / persist split (docs/plans/arbiter-flexibility.md, Phase 5)
// the route dispatches through generateRounds (plan, then persist) or, for a
// preview commit, commitPreviewedRound: both throw the persist's FK violation.
const generateSwissRound = vi.fn();
vi.mock("@/lib/pairing/round-generation/dispatch", () => ({
  generateRounds: (...a: unknown[]) => generateSwissRound(...a),
}));
let commitBody: unknown = null;
const commitPreviewedRound = vi.fn();
vi.mock("@/lib/pairing/round-generation/preview", () => ({
  parsePreviewCommit: (body: unknown) => (body ? { previewHash: "h", previewToken: "t" } : null),
  commitPreviewedRound: (...a: unknown[]) => commitPreviewedRound(...a),
  previewRoundGeneration: vi.fn(),
}));

function fkError(constraint: string) {
  return Object.assign(new Error("Foreign key constraint violated"), {
    name: "PrismaClientKnownRequestError",
    code: "P2003",
    meta: {
      modelName: "Pairing",
      driverAdapterError: { cause: { kind: "ForeignKeyConstraintViolation", constraint: { index: constraint } } },
    },
  });
}

async function callPost() {
  const { POST } = await import("../route");
  return POST(new Request("http://x/api/tournaments/t1/rounds", { method: "POST" }), {
    params: Promise.resolve({ id: "t1" }),
  }) as unknown as Promise<{ status: number; body: unknown }>;
}

beforeEach(() => {
  generateSwissRound.mockReset();
  commitPreviewedRound.mockReset();
  commitBody = null;
});

describe("POST /rounds — FK violation on a participant row", () => {
  test.each([
    "Pairing_whitePlayerId_fkey",
    "Pairing_blackPlayerId_fkey",
    "BoardPairing_whitePlayerId_fkey",
    "BoardPairing_blackPlayerId_fkey",
    "TeamPairing_homeTeamId_fkey",
    "TeamPairing_awayTeamId_fkey",
    "StageSlot_playerId_fkey",
    "StageSlot_teamId_fkey",
    "Round_stageId_fkey",
    "Round_tournamentId_fkey",
  ])("%s → 409 participantsChangedDuringGeneration, logged", async (constraint) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    generateSwissRound.mockRejectedValueOnce(fkError(constraint));
    await expect(callPost()).resolves.toEqual({
      status: 409,
      body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
    });
    // Not silent: a mapped violation that is not this race leaves a trace.
    expect(warn.mock.calls.some((c) => String(c[0]).includes(constraint))).toBe(true);
    warn.mockRestore();
  });

  test("a preview commit (the previewed plan persisted) answers the same 409", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    commitBody = { previewHash: "h", previewToken: "t" };
    commitPreviewedRound.mockRejectedValueOnce(fkError("Pairing_whitePlayerId_fkey"));
    await expect(callPost()).resolves.toEqual({
      status: 409,
      body: { error: "participantsChangedDuringGeneration", code: "PARTICIPANTS_CHANGED_DURING_GENERATION" },
    });
    expect(generateSwissRound).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test("another FK (the round of a pairing) stays a 500", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    generateSwissRound.mockRejectedValueOnce(fkError("Pairing_roundId_fkey"));
    const res = await callPost();
    expect(res.status).toBe(500);
    expect(warn.mock.calls.some((c) => String(c[0]).includes("Pairing_roundId_fkey"))).toBe(false);
    warn.mockRestore();
  });
});
