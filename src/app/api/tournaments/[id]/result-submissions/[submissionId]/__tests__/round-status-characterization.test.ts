/**
 * Characterization of PATCH /api/tournaments/[id]/result-submissions/[submissionId]
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D0) before it is
 * rewired onto the shared result writers of src/lib/results/.
 *
 * This route has its OWN round-status rule, deliberately different from the
 * rounds PATCH (Issue 4 keeps the rules as explicit options, not unified):
 *  - it never reads the round's current status, the tournament or its type —
 *    so it is NOT knockout-aware, and it writes IN_PROGRESS whenever any game
 *    of the round carries a result and not all do (whatever the round's status
 *    was, COMPLETED included);
 *  - it writes nothing when no game carries a result;
 *  - it never calls syncTournamentStatus and never takes an auto-backup, not
 *    even for an OVERRIDE.
 * Every statement of the transaction is pinned in order (helpers/tx-recorder.ts).
 *
 * Type coverage: the route never reads the tournament type. It only handles
 * individual pairings (`ResultSubmission.pairing`), so team tournaments
 * (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) have no submissions to decide; for
 * SWISS, ROUND_ROBIN, WAM and KNOCKOUT the behaviour is identical, which the
 * KNOCKOUT case below makes explicit.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
    })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
// The knockout later-round guard (FINDING-05) has its own tests
// (src/lib/results/__tests__/ko-later-round.test.ts): no later round here.
vi.mock("@/lib/results/ko-later-round", () => ({
  snapshotKoOutcome: vi.fn(async () => null),
  koOutcomeChangeBlock: vi.fn(async () => null),
}));
vi.mock("@/lib/audit", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    logAudit: vi.fn(async (args: unknown, tx?: unknown) => recorder.recordAudit(args, tx)),
    userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
  };
});

// The next round's push after a completing write (src/lib/push/next-round.ts).
vi.mock("@/lib/push/next-round", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/push/next-round")>()),
  fireNextRoundPaired: vi.fn(),
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { logAudit } from "@/lib/audit";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

interface Game {
  id: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: string;
  boardNumber: number;
  koBracketSlot?: number | null;
  koMatchNumber?: number | null;
}

let games: Game[];

function setup(opts: {
  games: Game[];
  submissionStatus?: string;
  claimedResult?: string;
  pairingId?: string;
  tournamentId?: string;
  missing?: boolean;
  lockedStatus?: string;
}) {
  games = opts.games.map((g) => ({ ...g }));
  const pairingId = opts.pairingId ?? "g1";
  recorder.reset();
  recorder.on("db.resultSubmission.findUnique", () =>
    opts.missing
      ? null
      : {
          id: "sub-1",
          pairingId,
          status: opts.submissionStatus ?? "PENDING",
          claimedResult: opts.claimedResult ?? "WHITE_WIN",
          pairing: {
            ...games.find((g) => g.id === pairingId)!,
            round: { id: "round-1", roundNumber: 4, tournamentId: opts.tournamentId ?? "t1" },
          },
        },
  );
  recorder.on("tx.pairing.update", (args) => {
    const { where, data } = args as { where: { id: string }; data: { result: string } };
    games.find((g) => g.id === where.id)!.result = data.result;
  });
  recorder.on("tx.pairing.findMany", () => games.map((g) => ({ ...g, roundId: "round-1" })));
  // Under the round lock: the round exists and the submission is as read before.
  recorder.on("tx.$queryRaw", () => [{ status: opts.lockedStatus ?? "IN_PROGRESS" }]);
  recorder.on("tx.resultSubmission.findUnique", () => ({
    status: opts.submissionStatus ?? "PENDING",
    pairing: { result: games.find((g) => g.id === pairingId)!.result },
  }));
}

function game(id: string, boardNumber: number, result = "NOT_PLAYED", black: string | null = `${id}-b`): Game {
  return { id, boardNumber, whitePlayerId: `${id}-w`, blackPlayerId: black, result };
}

type Res = { body: unknown; status: number };

async function decide(body: unknown): Promise<Res> {
  const { PATCH } = await import("../route");
  return (await PATCH({ json: () => Promise.resolve(body) } as Request, {
    params: Promise.resolve({ id: "t1", submissionId: "sub-1" }),
  })) as unknown as Res;
}

const roundWrites = () => recorder.log.filter((l) => l.startsWith("tx.round."));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  setup({ games: [game("g1", 1), game("g2", 2)] });
});

describe("result-submission decision — round-status rule", () => {
  test("APPROVE with another game still open → IN_PROGRESS; full statement order (no round/tournament read, no backup, no sync)", async () => {
    const res = await decide({ action: "APPROVE" });
    expect(res).toEqual({ status: 200, body: { status: "APPROVED", result: "WHITE_WIN" } });
    expect(games[0].result).toBe("WHITE_WIN");
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.resultSubmission.findUnique {"include":["pairing"],"where":{"id":"sub-1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.resultSubmission.findUnique {"select":["pairing","status"],"where":{"id":"sub-1"}}",
        "tx.resultSubmission.update {"data":{"status":"APPROVED"},"where":{"id":"sub-1"}}",
        "tx.pairing.update {"data":{"result":"WHITE_WIN"},"where":{"id":"g1"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}",
        "logAudit RESULT_SUBMISSION_DECIDED (tx)",
        "db.$transaction:commit",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
      ]
    `);
  });

  test("the last open game → COMPLETED (a bye row counts as decided)", async () => {
    setup({ games: [game("g1", 1), game("g2", 2, "DRAW"), game("bye", 3, "BYE", null)] });
    await decide({ action: "APPROVE" });
    expect(roundWrites()).toEqual([
      'tx.round.update {"data":{"status":"COMPLETED"},"where":{"id":"round-1"}}',
    ]);
  });

  test("IN_PROGRESS is written whenever some but not all games have a result — the current status is never consulted", async () => {
    setup({ games: [game("g1", 1), game("g2", 2, "DRAW"), game("g3", 3)] });
    await decide({ action: "APPROVE" });
    expect(roundWrites()).toEqual([
      'tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}',
    ]);
    expect(recorder.log.some((l) => l.includes("round.findUnique"))).toBe(false);
  });

  test("MARKED PIN: an OVERRIDE to NOT_PLAYED in a fully played round writes IN_PROGRESS (a COMPLETED round is reopened)", async () => {
    setup({ games: [game("g1", 1, "WHITE_WIN"), game("g2", 2, "DRAW")] });
    await decide({ action: "OVERRIDE", result: "NOT_PLAYED" });
    expect(roundWrites()).toEqual([
      'tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}',
    ]);
  });

  test("no game with a result (OVERRIDE to NOT_PLAYED, no bye) → no round write at all", async () => {
    await decide({ action: "OVERRIDE", result: "NOT_PLAYED" });
    expect(roundWrites()).toEqual([]);
  });

  test("MARKED PIN: not knockout-aware — a 5-game KO match decided 3-0 with two games unplayed stays IN_PROGRESS", async () => {
    // The rounds PATCH would COMPLETE this round (summarizeKoRoundStatus).
    const slot = (n: number, results: string[]) =>
      results.map((r, g) => ({
        ...game(`s${n}g${g + 1}`, n, r),
        whitePlayerId: `a${n}`,
        blackPlayerId: `b${n}`,
        koBracketSlot: n,
        koMatchNumber: g + 1,
      }));
    setup({
      pairingId: "s1g3",
      games: [
        ...slot(1, ["WHITE_WIN", "WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED", "NOT_PLAYED"]),
        ...slot(2, ["BLACK_WIN", "BLACK_WIN", "BLACK_WIN", "NOT_PLAYED", "NOT_PLAYED"]),
      ],
    });
    await decide({ action: "APPROVE" });
    expect(roundWrites()).toEqual([
      'tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}',
    ]);
  });
});

describe("result-submission decision — audit type and final result per action", () => {
  test.each([
    ["APPROVE", { action: "APPROVE" }, "WHITE_WIN", "RESULT_SUBMISSION_DECIDED"],
    ["APPROVE ignores a sent result", { action: "APPROVE", result: "BLACK_WIN" }, "WHITE_WIN", "RESULT_SUBMISSION_DECIDED"],
    ["OVERRIDE to a different result", { action: "OVERRIDE", result: "BLACK_WIN" }, "BLACK_WIN", "RESULT_OVERRIDDEN"],
    ["OVERRIDE to the claimed result", { action: "OVERRIDE", result: "WHITE_WIN" }, "WHITE_WIN", "RESULT_SUBMISSION_DECIDED"],
    // MARKED PIN: no result → the claimed one is written, but `result !==
    // claimedResult` (undefined !== "WHITE_WIN") labels it an override.
    ["OVERRIDE without a result", { action: "OVERRIDE" }, "WHITE_WIN", "RESULT_OVERRIDDEN"],
  ])("%s", async (_label, body, written, auditType) => {
    setup({ games: [game("g1", 1, "DRAW"), game("g2", 2)], submissionStatus: "PENDING" });
    const res = await decide(body);
    expect(res.body).toEqual({ status: "APPROVED", result: written });
    expect(games[0].result).toBe(written);
    expect(logAudit).toHaveBeenCalledTimes(1);
    const [args, tx] = vi.mocked(logAudit).mock.calls[0];
    expect(recorder.isTx(tx)).toBe(true);
    expect(args).toEqual({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: auditType,
      entity: { type: "pairing", id: "g1" },
      before: { result: "DRAW", claimedResult: "WHITE_WIN", status: "PENDING" },
      after: { result: written, status: "APPROVED" },
      meta: { submissionId: "sub-1", action: body.action },
    });
  });

  test("an OVERRIDE takes no auto-backup and runs the same statements as an approval", async () => {
    await decide({ action: "OVERRIDE", result: "BLACK_WIN" });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.resultSubmission.findUnique {"include":["pairing"],"where":{"id":"sub-1"}}",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]",
        "tx.resultSubmission.findUnique {"select":["pairing","status"],"where":{"id":"sub-1"}}",
        "tx.resultSubmission.update {"data":{"status":"APPROVED"},"where":{"id":"sub-1"}}",
        "tx.pairing.update {"data":{"result":"BLACK_WIN"},"where":{"id":"g1"}}",
        "tx.pairing.findMany {"where":{"roundId":"round-1"}}",
        "tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"round-1"}}",
        "logAudit RESULT_OVERRIDDEN (tx)",
        "db.$transaction:commit",
        "db.tournament.findUnique {"where":{"id":"t1"}}",
      ]
    `);
  });
});

describe("result-submission decision — guards", () => {
  test("there is no REJECT action: 400 invalidData without details, before the submission is read", async () => {
    const res = await decide({ action: "REJECT" });
    expect(res).toEqual({ status: 400, body: { error: "invalidData" } });
    expect(recorder.log).toEqual([]);
  });

  test("404 submissionNotFound for an unknown id and for another tournament's submission", async () => {
    setup({ games: [game("g1", 1)], missing: true });
    expect(await decide({ action: "APPROVE" })).toEqual({
      status: 404,
      body: { error: "submissionNotFound" },
    });
    setup({ games: [game("g1", 1)], tournamentId: "other" });
    expect(await decide({ action: "APPROVE" })).toEqual({
      status: 404,
      body: { error: "submissionNotFound" },
    });
    expect(recorder.log.some((l) => l.includes("$transaction"))).toBe(false);
  });

  test("409 submissionAlreadyApproved only for APPROVED", async () => {
    setup({ games: [game("g1", 1)], submissionStatus: "APPROVED" });
    expect(await decide({ action: "APPROVE" })).toEqual({
      status: 409,
      body: { error: "submissionAlreadyApproved" },
    });
  });

  test.each(["PENDING", "CONFIRMED", "DISPUTED"])(
    "a %s submission can be decided (only APPROVED is terminal)",
    async (submissionStatus) => {
      setup({ games: [game("g1", 1), game("g2", 2)], submissionStatus });
      const res = await decide({ action: "APPROVE" });
      expect(res.status).toBe(200);
    },
  );
});

describe("result-submission decision — concurrent writers on one round", () => {
  // Approving two submissions of the same round at once (or one approval next
  // to a rounds PATCH) must not leave the round IN_PROGRESS with every game
  // decided: the round row is locked first in the transaction, before the
  // submission flip and the result write.
  test("the round row is locked first in the transaction", async () => {
    const res = await decide({ action: "APPROVE" });
    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(recorder.log[begin + 1]).toBe(
      'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
    );
  });
});

describe("result-submission decision — the submission and game read under the round lock", () => {
  // Two arbiters approving the same submission both passed the
  // pre-transaction `status === "APPROVED"` check; the second then wrote its
  // own result over the first and logged a second decision whose `before`
  // (game result, submission status) was the stale pre-read. Under the round
  // lock the route re-reads the submission with its game and decides on that.
  test("a submission approved while this decision waited answers 409 submissionAlreadyApproved and writes nothing", async () => {
    recorder.on("tx.resultSubmission.findUnique", () => ({
      status: "APPROVED",
      pairing: { result: "WHITE_WIN" },
    }));

    const res = await decide({ action: "OVERRIDE", result: "BLACK_WIN" });

    expect(res).toEqual({ status: 409, body: { error: "submissionAlreadyApproved" } });
    expect(recorder.log.some((l) => l.startsWith("tx.pairing.update"))).toBe(false);
    expect(recorder.log.some((l) => l.startsWith("tx.resultSubmission.update"))).toBe(false);
    expect(roundWrites()).toEqual([]);
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the audit's before carries the game result and submission status read under the lock", async () => {
    recorder.on("tx.resultSubmission.findUnique", () => ({
      status: "CONFIRMED",
      pairing: { result: "DRAW" },
    }));

    const res = await decide({ action: "APPROVE" });

    expect(res.status).toBe(200);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      before: { result: "DRAW", claimedResult: "WHITE_WIN", status: "CONFIRMED" },
    });
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(recorder.log[begin + 1]).toBe(
      'tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["round-1"]',
    );
    expect(recorder.log[begin + 2]).toMatch(/^tx\.resultSubmission\.findUnique /);
  });
});

describe("result-submission decision — round deleted while the decision waited (G5)", () => {
  // The round (and with it the game and the submission) is gone when the
  // lock is granted: the pre-check's 404, not a P2025 500.
  test("the lock finds no round → 404 submissionNotFound, nothing written", async () => {
    recorder.on("tx.$queryRaw", () => []);
    recorder.on("tx.resultSubmission.findUnique", () => null);

    const res = await decide({ action: "APPROVE" });

    expect(res).toEqual({ status: 404, body: { error: "submissionNotFound" } });
    expect(recorder.log.some((l) => /^tx\.\w+\.(update|create)/.test(l))).toBe(false);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("result-submission decision — a knockout match a later round was paired from (FINDING-05)", () => {
  test("a decision that flips the match → 409 KO_RESULT_LATER_ROUND, no audit (the transaction rolls back)", async () => {
    const { snapshotKoOutcome, koOutcomeChangeBlock } = await import("@/lib/results/ko-later-round");
    setup({ games: [game("g1", 1, "WHITE_WIN"), game("g2", 2, "DRAW")], claimedResult: "BLACK_WIN" });
    vi.mocked(snapshotKoOutcome).mockResolvedValueOnce({} as never);
    vi.mocked(koOutcomeChangeBlock).mockResolvedValueOnce({
      code: "KO_RESULT_LATER_ROUND",
      error: { ns: "tournamentApi", key: "koResultChangesLaterRound" },
      params: { roundNumber: 1, laterRound: 2, latestRound: 2 },
      workaroundParams: { deleteRound: { roundNumber: 2 } },
    });

    const res = await decide({ action: "APPROVE" });

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "KO_RESULT_LATER_ROUND", block: { code: "KO_RESULT_LATER_ROUND" } });
    expect(vi.mocked(snapshotKoOutcome).mock.calls[0][1]).toBe("round-1");
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the first result of an open game takes no snapshot (nothing decided can flip)", async () => {
    const { snapshotKoOutcome } = await import("@/lib/results/ko-later-round");
    const res = await decide({ action: "APPROVE" });
    expect(res.status).toBe(200);
    expect(snapshotKoOutcome).not.toHaveBeenCalled();
  });
});

describe("push: the next round of a schedule is announced when this approval completes the round", () => {
  test("the approval of the last open game fires it once, after the commit", async () => {
    setup({ games: [game("g1", 1), game("g2", 2, "DRAW")] });
    vi.mocked(fireNextRoundPaired).mockImplementation((...a) => recorder.record("fireNextRoundPaired", a));
    await decide({ action: "APPROVE" });
    expect(fireNextRoundPaired).toHaveBeenCalledTimes(1);
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 4);
    expect(recorder.log.indexOf('fireNextRoundPaired ["t1",4]')).toBeGreaterThan(recorder.log.indexOf("db.$transaction:commit"));
  });

  test("an approval that leaves a game open does not fire it", async () => {
    await decide({ action: "APPROVE" });
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });

  test("a round that was COMPLETED before the write does not fire it again", async () => {
    setup({ games: [game("g1", 1, "DRAW"), game("g2", 2, "DRAW")], lockedStatus: "COMPLETED" });
    await decide({ action: "OVERRIDE", result: "WHITE_WIN" });
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});
