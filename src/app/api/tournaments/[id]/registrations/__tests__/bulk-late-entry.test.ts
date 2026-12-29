/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * POST …/registrations/bulk (approval) after the start
 * (docs/plans/arbiter-flexibility.md, Phase 4): like `POST …/players/bulk`,
 * one set of missed rounds for every approved late entrant, written as bye
 * rows; the same 400 / 409 refusals, notice and audit as the single approval.
 */

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({ requireTournamentAccess: vi.fn() }));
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
    tournament: { findUniqueOrThrow: vi.fn() },
    registration: { findMany: vi.fn(), updateMany: vi.fn() },
    player: { aggregate: vi.fn() },
    round: { count: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns: string) => (key: string) => `${ns}.${key}`),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(), userActor: vi.fn(() => ({ kind: "USER", id: "u1" })) }));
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
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { sendEmail } from "@/lib/email";
import { createAutoBackup } from "@/lib/backup";
import { revokeFideMode } from "@/lib/fide-mode";
import { loadLateEntryContext, type LateEntryContext } from "@/lib/late-entry/context";
import { insertLateEntryByes, LateEntryConflict } from "@/lib/late-entry/apply";
import { lateEntrySituation } from "@/lib/late-entry/missed-rounds";

const ROUNDS = [
  { roundNumber: 1, status: "COMPLETED" as const },
  { roundNumber: 2, status: "COMPLETED" as const },
];
function ctx(system: LateEntryContext["system"], fideMode: LateEntryContext["fideMode"] = "NONE"): LateEntryContext {
  return {
    system,
    situation: lateEntrySituation({ entity: "player", system, rounds: ROUNDS }),
    rounds: ROUNDS,
    koFirstRoundPaired: false,
    fideMode,
    pointsForBye: 1,
    pointsForRequestedBye: 0.5,
    boardCount: 1,
  };
}

let playerSeq = 0;
const tx = {
  player: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: `p${++playerSeq}`, ...data })),
  },
  registration: { update: vi.fn(async () => ({})) },
  user: { findUnique: vi.fn(async () => null) },
};

beforeEach(() => {
  vi.clearAllMocks();
  playerSeq = 0;
  vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1" } } } as never);
  vi.mocked(db.tournament.findUniqueOrThrow).mockResolvedValue({
    id: "t1",
    name: "Open",
    publicSlug: "open",
    defaultFeeStatus: "UNPAID",
  } as never);
  vi.mocked(db.registration.findMany).mockResolvedValue([
    { id: "reg-1", email: "a@example.com", status: "PENDING", tournamentId: "t1", playerData: { name: "A" } },
    { id: "reg-2", email: "b@example.com", status: "PENDING", tournamentId: "t1", playerData: { name: "B" } },
  ] as never);
  vi.mocked(db.player.aggregate).mockResolvedValue({ _max: { startingRank: 9 } } as never);
  vi.mocked(db.round.count).mockResolvedValue(2 as never);
  vi.mocked(db.$transaction).mockImplementation((async (cb: (t: unknown) => unknown) => cb(tx)) as never);
  vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS"));
  vi.mocked(insertLateEntryByes).mockImplementation(async (_tx, { missedRounds }) =>
    missedRounds.map((m) => ({ roundNumber: m.roundNumber, before: null, after: m.result })),
  );
});

type Res = { body: Record<string, unknown>; status: number };
async function bulk(body: unknown): Promise<Res> {
  const { POST } = await import("../bulk/route");
  return POST({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1" }),
  }) as unknown as Promise<Res>;
}

const approve = (extra: Record<string, unknown> = {}) =>
  bulk({ ids: ["reg-1", "reg-2"], status: "APPROVED", ...extra });

describe("bulk approval after the start", () => {
  test("every approved entrant gets the missed rounds, in one transaction; audited; answered", async () => {
    const missedRounds = [{ roundNumber: 1, result: "HALF_POINT_BYE" }];
    const res = await approve({ missedRounds });
    expect(res.status).toBe(200);
    // All entrants and their byes commit together: one conflict leaves no half-approved batch.
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(insertLateEntryByes).mock.calls.map((c) => c[1])).toEqual([
      { tournamentId: "t1", playerId: "p1", missedRounds },
      { tournamentId: "t1", playerId: "p2", missedRounds },
    ]);
    expect(res.body).toMatchObject({ processed: 2, status: "APPROVED", missedRounds, notice: null });
    expect(vi.mocked(logAudit).mock.calls.at(-1)![0]).toMatchObject({
      type: "REGISTRATION_APPROVED",
      meta: { bulk: true, processed: 2, lateEntry: true, missedRounds, byeRows: 2 },
    });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  test("a round not completed: 400 MISSED_ROUNDS_INVALID before anything is created", async () => {
    const res = await approve({ missedRounds: [{ roundNumber: 3, result: "BYE" }] });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("MISSED_ROUNDS_INVALID");
    expect(tx.player.create).not.toHaveBeenCalled();
    expect(tx.registration.update).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  test("a round reopened meanwhile: 409 MISSED_ROUNDS_CONFLICT, no e-mail", async () => {
    vi.mocked(insertLateEntryByes).mockRejectedValue(new LateEntryConflict("missedRoundNotCompleted", { round: 1 }));
    const res = await approve({ missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("MISSED_ROUNDS_CONFLICT");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  test("a round robin: approved, the not-paired notice; missed rounds refused", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("ROUND_ROBIN"));
    const ok = await approve();
    expect(ok.status).toBe(200);
    expect(ok.body.notice).toMatchObject({ code: "LATE_ENTRY_NOT_PAIRED" });
    const refused = await approve({ missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(refused.status).toBe(400);
  });

  test("FIDE mode: a full-point bye is the explained block; accepting backs up, audits and revokes", async () => {
    vi.mocked(loadLateEntryContext).mockResolvedValue(ctx("SWISS", "ACTIVE"));
    const missedRounds = [{ roundNumber: 1, result: "BYE" }];
    const blocked = await approve({ missedRounds });
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ block: { code: "LATE_ENTRY_FIDE_BYE" } });
    expect(tx.player.create).not.toHaveBeenCalled();

    // The block's acknowledgement is FIDE_MODE_LOCKED (breakGlass accepts too).
    const accepted = await approve({ missedRounds, acknowledge: ["FIDE_MODE_LOCKED"] });
    expect(accepted.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "BLOCK_OVERRIDE");
    expect(revokeFideMode).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logAudit).mock.calls.map((c) => c[0])).toContainEqual(
      expect.objectContaining({
        type: "BLOCK_OVERRIDDEN",
        meta: { block: "LATE_ENTRY_FIDE_BYE", action: "bulkApproveRegistrations" },
      }),
    );
  });

  test("before round 1: the answer is unchanged; missed rounds refused", async () => {
    vi.mocked(db.round.count).mockResolvedValue(0 as never);
    const res = await approve();
    expect(res.body).toEqual({ processed: 2, status: "APPROVED" });
    expect(loadLateEntryContext).not.toHaveBeenCalled();
    // One transaction for the batch (F-B9: all or nothing).
    expect(db.$transaction).toHaveBeenCalledTimes(1);

    const refused = await approve({ missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("MISSED_ROUNDS_INVALID");
  });

  test("a rejection ignores the late-entry fields", async () => {
    const res = await bulk({ ids: ["reg-1"], status: "REJECTED", missedRounds: [{ roundNumber: 1, result: "BYE" }] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ processed: 2, status: "REJECTED" });
    expect(insertLateEntryByes).not.toHaveBeenCalled();
  });
});
