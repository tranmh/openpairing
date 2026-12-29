/**
 * The `tx` writers of a player move (`../apply.ts`) against a recording
 * transaction: the statement order of each step and of each mode of
 * `applyPlayerMove` (re-point, re-point with a move back that reactivates
 * the target row, withdraw-and-copy with and without a reactivation). The
 * late-entry writers and the starting-rank settle are recorded as calls:
 * their own statements are tested in their modules.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

vi.mock("@/lib/late-entry/apply", () => ({
  applyMissedRounds: vi.fn(async (_tx: unknown, args: { playerId: string }) => {
    recorder.record("applyMissedRounds", [args]);
    return [{ roundNumber: 1, result: "BYE_ZERO", applied: true }];
  }),
  insertLateEntryByes: vi.fn(async (_tx: unknown, args: { playerId: string }) => {
    recorder.record("insertLateEntryByes", [args]);
    return [{ roundNumber: 1, result: "BYE_ZERO", applied: true }];
  }),
}));
vi.mock("@/lib/starting-rank", () => ({
  settleStartingRanks: vi.fn(async (_tx: unknown, tournamentId: string, ids: readonly string[]) => {
    recorder.record("settleStartingRanks", [tournamentId, ids]);
  }),
}));

import {
  applyPlayerMove,
  lockMovePlayers,
  lockMoveRounds,
  lockMoveTournaments,
  settlePlayerMove,
  type MovingPlayer,
} from "../apply";
import { planPlayerMove, type MovePlan } from "@/lib/player-move";

type Tx = Prisma.TransactionClient;

function inTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const db = recorder.db as unknown as { $transaction: <R>(f: (tx: Tx) => Promise<R>) => Promise<R> };
  return db.$transaction(fn);
}

/** The statements between begin and commit, each as `scope.model.method` (or the recorded call). */
function statements(): string[] {
  return recorder.log
    .filter((l) => !/^db\.\$transaction/.test(l))
    .map((l) => l.split(" ")[0]);
}

function line(prefix: string): string {
  const found = recorder.log.find((l) => l.startsWith(prefix));
  if (!found) throw new Error(`no line ${prefix}`);
  return found;
}

function mover(id: string, extra: Partial<MovingPlayer> = {}): MovingPlayer {
  return {
    id,
    startingRank: 1,
    name: `Player ${id}`,
    email: null,
    title: null,
    ratingNational: 1800,
    ratingInternational: 1900,
    fideId: null,
    nationalId: null,
    birthDate: null,
    federation: null,
    sex: null,
    club: null,
    clubNumber: null,
    klassenstufe: null,
    publicRemark: null,
    staffRemark: null,
    pkz: null,
    dwzIndex: null,
    kFactor: null,
    type: null,
    userId: null,
    preferredLocale: "de",
    profileConsent: "NONE",
    photoConsent: false,
    acceptedRulesVersion: null,
    acceptedPrivacyVersion: null,
    entryFeeStatus: "UNPAID",
    registeredBy: null,
    ...extra,
  } as MovingPlayer;
}

const REPOINT: MovePlan = planPlayerMove({ sourceStarted: false, destStarted: false });
const REPOINT_LATE: MovePlan = planPlayerMove({ sourceStarted: false, destStarted: true });
const COPY: MovePlan = planPlayerMove({ sourceStarted: true, destStarted: false });
const COPY_LATE: MovePlan = planPlayerMove({ sourceStarted: true, destStarted: true });

function apply(plan: MovePlan, opts: { ordered?: MovingPlayer[]; reactivate?: Map<string, string>; group?: string } = {}) {
  const ordered = opts.ordered ?? [mover("a1"), mover("a2")];
  return inTx((tx) =>
    applyPlayerMove(tx, {
      sourceId: "ta",
      destinationTournamentId: "tb",
      lockedPlan: plan,
      ordered,
      movedIds: ordered.map((p) => p.id),
      reactivate: opts.reactivate ?? new Map(),
      groupData: opts.group ? { group: opts.group } : {},
      missedRounds: [{ roundNumber: 1, result: "BYE_ZERO" }] as never,
      withdrawnReason: "moved to B",
    }),
  );
}

beforeEach(() => {
  recorder.reset();
});

describe("lockMoveRounds", () => {
  it("both tournaments' rounds in id order, then the started counts: the plan under the lock", async () => {
    const counts = [1, 0];
    recorder.on("tx.round.count", () => counts.shift());
    const plan = await inTx((tx) => lockMoveRounds(tx, "tz", "tb"));
    expect(recorder.log.filter((l) => l.startsWith("tx."))).toEqual([
      'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["tb"]',
      'tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["tz"]',
      'tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"tz"}}',
      'tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"tb"}}',
    ]);
    expect(plan).toEqual(planPlayerMove({ sourceStarted: true, destStarted: false }));
  });
});

describe("lockMovePlayers", () => {
  function locked(rows: Record<string, string[]>) {
    recorder.on("tx.$queryRaw", (_sql, tournamentId) => (rows[tournamentId as string] ?? []).map((id) => ({ id })));
  }

  it("every player of each tournament in one statement, in id order; true when every mover is locked", async () => {
    locked({ ta: ["a1", "a2"], tb: ["b1"] });
    expect(await inTx((tx) => lockMovePlayers(tx, "tb", "ta", ["b1"]))).toBe(true);
    expect(recorder.log.filter((l) => l.startsWith("tx."))).toEqual([
      'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["ta"]',
      'tx.$queryRaw SELECT "id" FROM "Player" WHERE "tournamentId" = ? FOR NO KEY UPDATE ["tb"]',
    ]);
  });

  it("a mover deleted (or moved away) since the read: false", async () => {
    locked({ ta: ["a1"], tb: [] });
    expect(await inTx((tx) => lockMovePlayers(tx, "ta", "tb", ["a1", "a2"]))).toBe(false);
  });
});

describe("applyPlayerMove — re-point", () => {
  it("each mover's row moves (provisional rank 0), then the source's baggage goes, in one batch per table", async () => {
    const out = await apply(REPOINT, { group: "G1" });
    expect(statements()).toEqual([
      "tx.player.update",
      "tx.player.update",
      "tx.teamMember.deleteMany",
      "tx.forbiddenPair.deleteMany",
      "tx.excludedRound.deleteMany",
      "tx.checkIn.deleteMany",
      "tx.stageSlot.deleteMany",
      "tx.registration.updateMany",
    ]);
    expect(line("tx.player.update")).toContain('"startingRank":0');
    expect(line("tx.player.update")).toContain('"tournamentId":"tb"');
    expect(line("tx.player.update")).toContain('"group":"G1"');
    expect(line("tx.player.update")).not.toContain("ratingNationalAtStart\":1800");
    expect(line("tx.forbiddenPair.deleteMany")).toContain('"tournamentId":"ta"');
    expect(line("tx.registration.updateMany")).toContain('"data":{"tournamentId":"tb"}');
    expect(out).toEqual({
      moves: [
        { sourcePlayerId: "a1", targetPlayerId: "a1", mode: "repointed", missedRounds: [] },
        { sourcePlayerId: "a2", targetPlayerId: "a2", mode: "repointed", missedRounds: [] },
      ],
      ranked: ["a1", "a2"],
    });
  });

  it("into a started target: the rating snapshot taken now, the missed rounds written per mover after the baggage", async () => {
    const out = await apply(REPOINT_LATE, { ordered: [mover("a1")] });
    expect(statements()).toEqual([
      "tx.player.update",
      "tx.teamMember.deleteMany",
      "tx.forbiddenPair.deleteMany",
      "tx.excludedRound.deleteMany",
      "tx.checkIn.deleteMany",
      "tx.stageSlot.deleteMany",
      "tx.registration.updateMany",
      "insertLateEntryByes",
    ]);
    expect(line("tx.player.update")).toContain('"ratingInternationalAtStart":1900,"ratingNationalAtStart":1800');
    expect(out.moves[0]).toMatchObject({ mode: "repointed", missedRounds: [{ roundNumber: 1 }] });
  });
});

describe("applyPlayerMove — re-point with a move back (reactivation)", () => {
  it("the target row reactivated, the source registration handed over, the source row deleted; no baggage for it", async () => {
    recorder.on("tx.registration.count", () => 0);
    const out = await apply(REPOINT_LATE, { ordered: [mover("a1"), mover("a2")], reactivate: new Map([["a2", "b9"]]) });
    expect(statements()).toEqual([
      // a1 is re-pointed …
      "tx.player.update",
      "tx.teamMember.deleteMany",
      "tx.forbiddenPair.deleteMany",
      "tx.excludedRound.deleteMany",
      "tx.checkIn.deleteMany",
      "tx.stageSlot.deleteMany",
      "tx.registration.updateMany",
      // … a2 moves back onto b9
      "tx.player.update",
      "tx.registration.count",
      "tx.registration.updateMany",
      "tx.player.delete",
      // the missed rounds: a1 a late entrant, b9 only where it has nothing
      "insertLateEntryByes",
      "applyMissedRounds",
    ]);
    const lines = recorder.log.filter((l) => l.startsWith("tx."));
    expect(lines[0]).toContain('"where":{"id":"a1"}');
    expect(lines[1]).toContain('{"playerId":{"in":["a1"]}}');
    expect(lines[7]).toBe('tx.player.update {"data":{"active":true,"withdrawnAt":null,"withdrawnReason":null},"where":{"id":"b9"}}');
    expect(lines[9]).toBe('tx.registration.updateMany {"data":{"playerId":"b9","tournamentId":"tb"},"where":{"playerId":"a2"}}');
    expect(lines[10]).toBe('tx.player.delete {"where":{"id":"a2"}}');
    expect(line("applyMissedRounds")).toContain('"onlyEmptyRounds":true');
    expect(line("applyMissedRounds")).toContain('"playerId":"b9"');
    expect(out.moves).toEqual([
      { sourcePlayerId: "a1", targetPlayerId: "a1", mode: "repointed", missedRounds: [{ roundNumber: 1, result: "BYE_ZERO", applied: true }] },
      {
        sourcePlayerId: "a2",
        targetPlayerId: "b9",
        mode: "reactivated",
        missedRounds: [{ roundNumber: 1, result: "BYE_ZERO", applied: true }],
        sourceRowDeleted: true,
      },
    ]);
    expect(out.ranked).toEqual(["a1"]);
  });

  it("the person already registered in the target: the source registration is deleted, not handed over", async () => {
    recorder.on("tx.registration.count", () => 1);
    await apply(REPOINT, { ordered: [mover("a2")], reactivate: new Map([["a2", "b9"]]) });
    expect(statements()).toEqual(["tx.player.update", "tx.registration.count", "tx.registration.deleteMany", "tx.player.delete"]);
    expect(line("tx.registration.deleteMany")).toBe('tx.registration.deleteMany {"where":{"playerId":"a2"}}');
    // Neither started: no missed rounds.
    expect(recorder.log.some((l) => l.startsWith("applyMissedRounds"))).toBe(false);
  });
});

describe("applyPlayerMove — withdraw-and-copy", () => {
  it("the board games read once; per mover: source row withdrawn, roster place dropped, copy created", async () => {
    recorder.on("tx.boardPairing.findMany", () => []);
    recorder.on("tx.player.create", () => ({ id: "new-1" }));
    const out = await apply(COPY, { ordered: [mover("a1")], group: "G2" });
    expect(statements()).toEqual([
      "tx.boardPairing.findMany",
      "tx.player.update",
      "tx.teamMember.deleteMany",
      "tx.player.create",
    ]);
    expect(line("tx.player.update")).toBe(
      'tx.player.update {"data":{"active":false,"withdrawnAt":"<Date>","withdrawnReason":"moved to B"},"where":{"id":"a1"}}',
    );
    expect(line("tx.player.create")).toContain('"tournamentId":"tb"');
    expect(line("tx.player.create")).toContain('"group":"G2"');
    expect(out).toEqual({
      moves: [{ sourcePlayerId: "a1", targetPlayerId: "new-1", mode: "copied", missedRounds: [] }],
      ranked: ["new-1"],
    });
  });

  it("a member with board games keeps the roster place; a started target gets the copy's missed rounds", async () => {
    recorder.on("tx.boardPairing.findMany", () => [{ whitePlayerId: "a1", blackPlayerId: "x" }]);
    recorder.on("tx.player.create", () => ({ id: "new-1" }));
    const out = await apply(COPY_LATE, { ordered: [mover("a1")] });
    expect(statements()).toEqual(["tx.boardPairing.findMany", "tx.player.update", "tx.player.create", "insertLateEntryByes"]);
    expect(line("insertLateEntryByes")).toContain('"playerId":"new-1"');
    expect(out.moves[0]).toMatchObject({ mode: "copied", targetPlayerId: "new-1", missedRounds: [{ roundNumber: 1 }] });
  });

  it("moving back into a started target: the withdrawn target row is reactivated instead of a copy", async () => {
    recorder.on("tx.boardPairing.findMany", () => []);
    const out = await apply(COPY_LATE, { ordered: [mover("a1")], reactivate: new Map([["a1", "b9"]]) });
    expect(statements()).toEqual([
      "tx.boardPairing.findMany",
      "tx.player.update",
      "tx.teamMember.deleteMany",
      "tx.player.update",
      "applyMissedRounds",
    ]);
    expect(recorder.log.filter((l) => l.startsWith("tx.player.update"))[1]).toContain('"where":{"id":"b9"}');
    expect(out).toEqual({
      moves: [{ sourcePlayerId: "a1", targetPlayerId: "b9", mode: "reactivated", missedRounds: [{ roundNumber: 1, result: "BYE_ZERO", applied: true }] }],
      ranked: [],
    });
  });
});

describe("lockMoveTournaments", () => {
  it("both Tournament rows in one statement (id order), then the started counts", async () => {
    const counts = [0, 1];
    recorder.on("tx.round.count", () => counts.shift());
    const plan = await inTx((tx) => lockMoveTournaments(tx, "tz", "tb"));
    expect(recorder.log.filter((l) => l.startsWith("tx."))).toEqual([
      'tx.$queryRaw SELECT "id" FROM "Tournament" WHERE "id" = ANY(?) ORDER BY "id" FOR NO KEY UPDATE [["tb","tz"]]',
      'tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"tz"}}',
      'tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"tb"}}',
    ]);
    expect(plan).toEqual(planPlayerMove({ sourceStarted: false, destStarted: true }));
  });
});

describe("settlePlayerMove", () => {
  const settle = (plan: MovePlan, host: string | null) =>
    inTx((tx) =>
      settlePlayerMove(tx, {
        sourceId: "ta",
        destinationTournamentId: "tb",
        lockedPlan: plan,
        ranked: ["a1"],
        movedIds: ["a1"],
        source: { rrHostPlayerId: host },
      }),
    );

  it("the final ranks, then a re-pointed RR host cleared in the source", async () => {
    await settle(REPOINT, "a1");
    expect(statements()).toEqual(["settleStartingRanks", "tx.tournament.update"]);
    expect(line("tx.tournament.update")).toBe('tx.tournament.update {"data":{"rrHostPlayerId":null},"where":{"id":"ta"}}');
  });

  it("a withdrawn source row stays the host; a host who did not move stays", async () => {
    await settle(COPY, "a1");
    await settle(REPOINT, "other");
    expect(statements()).toEqual(["settleStartingRanks", "settleStartingRanks"]);
  });
});
