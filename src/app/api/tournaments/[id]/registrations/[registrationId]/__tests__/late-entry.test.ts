import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Approving a registration after the start (docs/plans/arbiter-flexibility.md,
 * Phase 4): the missed rounds become bye rows in one transaction with the
 * player; a fixed schedule answers the not-paired notice.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
const mockPlayerCreate = vi.fn();
// The starting rank is read under the Tournament row (FINDING-11,
// src/lib/starting-rank.ts; the lock is pinned in its own test): here it
// answers the mocked maximum + 1.
vi.mock("@/lib/starting-rank", async () => {
  const { db } = await import("@/lib/db");
  return {
    nextStartingRank: vi.fn(async (tx: { player?: { aggregate?: unknown } }, tournamentId: string) => {
      const client = (tx?.player?.aggregate ? tx : db) as typeof db;
      const max = (await client.player.aggregate({ where: { tournamentId }, _max: { startingRank: true } } as never)) as
        | { _max?: { startingRank?: number | null } }
        | undefined;
      return (max?._max?.startingRank ?? 0) + 1;
    }),
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    registration: { findUnique: vi.fn(), update: vi.fn() },
    tournament: { findUnique: vi.fn() },
    player: { aggregate: vi.fn(), create: (...a: unknown[]) => mockPlayerCreate(...a) },
    round: { count: vi.fn() },
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ session: { user: { id: "arbiter-1", role: "ARBITER" } } })),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ kind: "USER", id: "arbiter-1" })) }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => undefined) }));
vi.mock("@/lib/email-templates", () => ({
  registrationApprovedEmail: vi.fn(async () => "<html/>"),
  registrationRejectedEmail: vi.fn(async () => "<html/>"),
}));
vi.mock("@/lib/url/server-base-url", () => ({ getServerBaseUrl: vi.fn(() => "https://example.test") }));
vi.mock("@/lib/profile/user-resolver", () => ({
  shouldAutoClaim: vi.fn(() => false),
  autoClaimMatchingProfile: vi.fn(async () => null),
}));
vi.mock("@/lib/profile/key", () => ({ derivePlayerProfileKey: vi.fn(() => null) }));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn().mockResolvedValue("b") }));
vi.mock("@/lib/fide-mode", () => ({ revokeFideMode: vi.fn() }));
vi.mock("@/lib/late-entry/context", () => ({ loadLateEntryContext: vi.fn() }));
vi.mock("@/lib/late-entry/apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/late-entry/apply")>()),
  insertLateEntryByes: vi.fn(),
  // The first statement of the transaction (src/lib/late-entry/apply.ts); the rounds lock is a no-op here.
  lockMissedRounds: vi.fn(async () => undefined),
}));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { insertLateEntryByes } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "COMPLETED" as const },
];
function ctx(system: LateEntryContext["system"]): LateEntryContext {
  return {
    system,
    situation: lateEntrySituation({ entity: "player", system, rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode: "NONE",
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 4,
  };
}

const tx = { player: { create: (...a: unknown[]) => mockPlayerCreate(...a) } };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.registration.findUnique).mockResolvedValue({
    id: "reg-1",
    email: "late@example.com",
    status: "PENDING",
    tournamentId: "t1",
    playerData: { name: "Late", ratingNational: 1500 },
  } as never);
  vi.mocked(db.registration.update).mockResolvedValue({} as never);
  vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "t1", name: "Open", publicSlug: "open", defaultFeeStatus: "UNPAID" } as never);
  vi.mocked(db.player.aggregate).mockResolvedValue({ _max: { startingRank: 9 } } as never);
  vi.mocked(db.round.count).mockResolvedValue(2 as never);
  vi.mocked(db.user.findUnique).mockResolvedValue(null as never);
  mockPlayerCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "p-new", ...data }));
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS"));
  vi.mocked(insertLateEntryByes).mockImplementation(async (_tx, { missedRounds }) =>
    missedRounds.map((m) => ({ roundNumber: m.roundNumber, before: null, after: m.result })),
  );
});

async function approve(body: object) {
  const { PATCH } = await import("../route");
  return (await PATCH({ json: async () => body } as unknown as Request, {
    params: Promise.resolve({ id: "t1", registrationId: "reg-1" }),
  })) as unknown as { status: number; body: Record<string, unknown> };
}

describe("approving a late registration", () => {
  it("the player and the bye rows in one transaction; audited; answered", async () => {
    const res = await approve({ status: "APPROVED", missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }] });
    expect(res.status).toBe(200);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(insertLateEntryByes).toHaveBeenCalledWith(tx, {
      tournamentId: "t1",
      playerId: "p-new",
      missedRounds: [{ roundNumber: 1, result: "ZERO_POINT_BYE" }],
    });
    expect(res.body).toMatchObject({ status: "APPROVED", missedRounds: [{ roundNumber: 1, after: "ZERO_POINT_BYE" }] });
    expect(vi.mocked(logAudit).mock.calls[0]![0]).toMatchObject({
      type: "REGISTRATION_APPROVED",
      meta: { lateEntry: true },
    });
  });

  it("a round not completed: 400 before anything is created", async () => {
    const res = await approve({ status: "APPROVED", missedRounds: [{ roundNumber: 3, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(mockPlayerCreate).not.toHaveBeenCalled();
    expect(db.registration.update).not.toHaveBeenCalled();
  });

  it("a round robin: approved, the not-paired notice", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("ROUND_ROBIN"));
    const res = await approve({ status: "APPROVED" });
    expect(res.status).toBe(200);
    expect(res.body.notice).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED" });
    // No bye rows: the transaction only reads the starting rank under the Tournament row (FINDING-11).
    expect(insertLateEntryByes).not.toHaveBeenCalled();
  });

  it("before round 1: unchanged answer", async () => {
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    const res = await approve({ status: "APPROVED" });
    expect(res.body).toEqual({ status: "APPROVED", playerId: "p-new" });
    expect(loadLateEntryContext).not.toHaveBeenCalled();
  });
});
