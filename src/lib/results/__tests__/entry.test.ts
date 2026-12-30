import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { INDIVIDUAL_TYPES } from "@/lib/tournament-types";

const ko = vi.hoisted(() => ({
  snapshotKoOutcome: vi.fn(),
  koOutcomeChangeBlock: vi.fn(),
}));
vi.mock("../ko-later-round", () => ko);

import { enterIndividualResultsTx, enterTeamResultsTx, lockRoundForEntry } from "../entry";

/**
 * A transaction double: the round lock answers `locked`, `<model>.<method>`
 * answers from `answers`; every statement is logged in order.
 */
function mockTx(locked: RoundStatus | null, answers: Record<string, (arg: unknown) => unknown> = {}) {
  const calls: string[] = [];
  const tx = new Proxy(
    {},
    {
      get: (_t, model: string) =>
        model === "$queryRaw"
          ? async (strings: TemplateStringsArray) => {
              calls.push(`lock ${strings.join("?").replace(/\s+/g, " ").trim()}`);
              return locked === null ? [] : [{ status: locked }];
            }
          : new Proxy(
              {},
              {
                get: (_m, method: string) => async (arg: unknown) => {
                  calls.push(`${model}.${method} ${JSON.stringify(arg)}`);
                  // A team round's postponement requests (team leagues): none.
                  const answer = answers[`${model}.${method}`] ?? (model === "postponementRequest" && method === "findMany" ? () => [] : undefined);
                  return answer?.(arg);
                },
              },
            ),
    },
  ) as unknown as Prisma.TransactionClient;
  return { tx, calls };
}

const LOCK = 'lock SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE';
/** Team leagues: the open postponement requests of the round, read after its status (closed when decided). */
const OPEN_REQUESTS =
  'postponementRequest.findMany {"where":{"teamPairing":{"roundId":"r1"},"status":{"in":["REQUESTED","CONSENTED","DECLINED"]}},"select":{"id":true,"teamPairing":{"select":{"reportStatus":true,"boardPairings":{"select":{"result":true,"blackPlayerId":true}}}}}}';

function game(id: string, result: string, blackPlayerId: string | null = `b-${id}`, boardNumber = 1) {
  return {
    id,
    result,
    whitePlayerId: `w-${id}`,
    blackPlayerId,
    boardNumber,
    koBracketSlot: null,
    koMatchNumber: null,
  };
}

const ROUND = { id: "r1", koTiebreakStage: null };

beforeEach(() => {
  ko.snapshotKoOutcome.mockReset().mockResolvedValue({ snapshot: true });
  ko.koOutcomeChangeBlock.mockReset().mockResolvedValue(null);
});

describe("lockRoundForEntry", () => {
  it.each<[RoundStatus | null, unknown]>([
    [null, { ok: false, code: "ROUND_GONE" }],
    ["COMPLETED", { ok: false, code: "ROUND_COMPLETED" }],
    ["PAIRED", { ok: true, status: "PAIRED" }],
    ["IN_PROGRESS", { ok: true, status: "IN_PROGRESS" }],
    ["PENDING", { ok: true, status: "PENDING" }],
  ])("locked status %s → %j", async (status, expected) => {
    const m = mockTx(status);
    expect(await lockRoundForEntry(m.tx, "r1")).toEqual(expected);
    expect(m.calls).toEqual([LOCK]);
  });
});

describe("enterIndividualResultsTx", () => {
  const input = (over: Partial<Parameters<typeof enterIndividualResultsTx>[1]> = {}) => ({
    round: ROUND,
    stagePairingSystem: null,
    tournament: { type: "SWISS" as TournamentType, koGamesPerMatch: 1 },
    results: [{ pairingId: "p1", result: "WHITE_WIN" as const }],
    overridesBefore: 0,
    ...over,
  });

  it.each<[RoundStatus | null, string]>([
    [null, "ROUND_GONE"],
    ["COMPLETED", "ROUND_COMPLETED"],
  ])("a round %s under the lock refuses before any other statement", async (status, code) => {
    const m = mockTx(status);
    expect(await enterIndividualResultsTx(m.tx, input())).toEqual({ ok: false, code });
    expect(m.calls).toEqual([LOCK]);
  });

  it("a first entry: lock, games as locked, writes, re-read, round status; changes for the audit", async () => {
    const m = mockTx("PAIRED", {
      "pairing.findMany": (arg) =>
        (arg as { where: { id?: unknown } }).where.id
          ? [game("p1", "NOT_PLAYED")]
          : [game("p1", "WHITE_WIN"), game("p2", "NOT_PLAYED", "b2", 2)],
    });
    const out = await enterIndividualResultsTx(m.tx, input());
    expect(out).toEqual({ ok: true, overrideCount: 0, changes: [{ id: "p1", from: "NOT_PLAYED", to: "WHITE_WIN" }], completed: false });
    expect(m.calls).toEqual([
      LOCK,
      'pairing.findMany {"where":{"roundId":"r1","id":{"in":["p1"]}}}',
      'pairing.update {"where":{"id":"p1"},"data":{"result":"WHITE_WIN"}}',
      'pairing.findMany {"where":{"roundId":"r1"}}',
      'round.update {"where":{"id":"r1"},"data":{"status":"IN_PROGRESS"}}',
    ]);
    expect(ko.snapshotKoOutcome).not.toHaveBeenCalled();
    expect(ko.koOutcomeChangeBlock).toHaveBeenCalledWith(expect.anything(), null, undefined);
  });

  // The completion rule of every individual type: one game, its result entered.
  for (const type of INDIVIDUAL_TYPES) {
    it(`${type}: the last result completes the round`, async () => {
      const m = mockTx("IN_PROGRESS", {
        "pairing.findMany": (arg) =>
          (arg as { where: { id?: unknown } }).where.id ? [game("p1", "NOT_PLAYED")] : [game("p1", "WHITE_WIN")],
      });
      const out = await enterIndividualResultsTx(m.tx, input({ tournament: { type, koGamesPerMatch: 1 } }));
      expect(out).toMatchObject({ ok: true, completed: true });
      expect(m.calls.at(-1)).toBe('round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}');
    });
  }

  it("INVALID: the validator refuses the games as locked; nothing written", async () => {
    const m = mockTx("PAIRED", { "pairing.findMany": () => [] });
    expect(await enterIndividualResultsTx(m.tx, input())).toEqual({
      ok: false,
      code: "INVALID",
      error: { code: "pairingNotInRound", params: { pairingId: "p1" } },
    });
    expect(m.calls).toHaveLength(2);
  });

  it("INVALID: a bye under the lock", async () => {
    const m = mockTx("PAIRED", { "pairing.findMany": () => [game("p1", "BYE", null)] });
    const out = await enterIndividualResultsTx(m.tx, input());
    expect(out).toEqual({ ok: false, code: "INVALID", error: { code: "cannotUpdateByeResult" } });
  });

  it("OVERRIDE_SEEN_UNDER_LOCK: an override the pre-read did not see; nothing written", async () => {
    const m = mockTx("IN_PROGRESS", { "pairing.findMany": () => [game("p1", "DRAW")] });
    expect(await enterIndividualResultsTx(m.tx, input())).toEqual({ ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" });
    expect(m.calls).toHaveLength(2);
  });

  it("an override the pre-read saw: KO snapshot before the write, the block after it", async () => {
    const block = { code: "KO_RESULT_LATER_ROUND" } as BlockInstance;
    ko.koOutcomeChangeBlock.mockResolvedValue(block);
    const m = mockTx("IN_PROGRESS", { "pairing.findMany": () => [game("p1", "DRAW")] });
    const out = await enterIndividualResultsTx(m.tx, input({ overridesBefore: 1 }));
    expect(out).toEqual({ ok: false, code: "BLOCKED", block });
    expect(ko.snapshotKoOutcome).toHaveBeenCalledWith(expect.anything(), "r1");
    expect(ko.koOutcomeChangeBlock).toHaveBeenCalledWith(expect.anything(), { snapshot: true }, undefined);
    // The write happened (the route's exit rolls it back); no status write.
    expect(m.calls.at(-1)).toBe('pairing.update {"where":{"id":"p1"},"data":{"result":"WHITE_WIN"}}');
  });

  it("an override the pre-read saw, no block: counted for the audit", async () => {
    const m = mockTx("IN_PROGRESS", { "pairing.findMany": () => [game("p1", "DRAW")] });
    const out = await enterIndividualResultsTx(m.tx, input({ overridesBefore: 1 }));
    expect(out).toEqual({ ok: true, overrideCount: 1, changes: [{ id: "p1", from: "DRAW", to: "WHITE_WIN" }], completed: true });
  });
});

describe("enterTeamResultsTx", () => {
  // One match: board b1 (home white) and b2; a bye match with board bye1.
  const match = (b1: string, b2 = "NOT_PLAYED") => ({
    id: "tp1",
    awayTeamId: "away",
    boardPairings: [
      { id: "b1", boardNumber: 1, result: b1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
      { id: "b2", boardNumber: 2, result: b2, whitePlayerId: "a2", blackPlayerId: "h2", whiteIsHome: false },
    ],
    homeTeam: { members: [{ playerId: "h1" }, { playerId: "h2" }] },
    awayTeam: { members: [{ playerId: "a1" }, { playerId: "a2" }] },
  });
  const bye = {
    id: "tp2",
    awayTeamId: null,
    boardPairings: [{ id: "bye1", boardNumber: 1, result: "BYE", whitePlayerId: "x1", blackPlayerId: null }],
    homeTeam: { members: [] },
    awayTeam: null,
  };
  const input = (over: Partial<Parameters<typeof enterTeamResultsTx>[1]> = {}) => ({
    roundId: "r1",
    boardResults: [{ boardPairingId: "b1", result: "WHITE_WIN" as const }],
    overridesBefore: 0,
    ...over,
  });
  const LOCKED_MATCHES =
    'teamPairing.findMany {"where":{"roundId":"r1"},"include":{"boardPairings":true,' +
    '"homeTeam":{"include":{"members":{"select":{"playerId":true}}}},' +
    '"awayTeam":{"include":{"members":{"select":{"playerId":true}}}}}}';

  it.each<[RoundStatus | null, string]>([
    [null, "ROUND_GONE"],
    ["COMPLETED", "ROUND_COMPLETED"],
  ])("a round %s under the lock refuses before any other statement", async (status, code) => {
    const m = mockTx(status);
    expect(await enterTeamResultsTx(m.tx, input())).toEqual({ ok: false, code });
    expect(m.calls).toEqual([LOCK]);
  });

  it("a first entry: lock, matches as locked, writes, match score, boards re-read, round status", async () => {
    const m = mockTx("PAIRED", {
      "teamPairing.findMany": () => [match("NOT_PLAYED"), bye],
      "boardPairing.findMany": (arg) =>
        (arg as { where: { teamPairingId?: string } }).where.teamPairingId
          ? match("WHITE_WIN").boardPairings
          : [...match("WHITE_WIN").boardPairings, ...bye.boardPairings],
    });
    const out = await enterTeamResultsTx(m.tx, input());
    expect(out).toEqual({ ok: true, overrideCount: 0, changes: [{ id: "b1", from: "NOT_PLAYED", to: "WHITE_WIN" }], completed: false });
    expect(m.calls).toEqual([
      LOCK,
      LOCKED_MATCHES,
      'boardPairing.update {"where":{"id":"b1"},"data":{"result":"WHITE_WIN"}}',
      'boardPairing.findMany {"where":{"teamPairingId":"tp1"}}',
      'teamPairing.update {"where":{"id":"tp1"},"data":{"homeScore":1,"awayScore":0}}',
      'boardPairing.findMany {"where":{"teamPairing":{"roundId":"r1"}}}',
      'round.update {"where":{"id":"r1"},"data":{"status":"IN_PROGRESS"}}',
      OPEN_REQUESTS,
    ]);
    expect(ko.snapshotKoOutcome).not.toHaveBeenCalled();
  });

  it("the last board completes the round", async () => {
    const m = mockTx("IN_PROGRESS", {
      "teamPairing.findMany": () => [match("NOT_PLAYED", "DRAW")],
      "boardPairing.findMany": () => match("WHITE_WIN", "DRAW").boardPairings,
    });
    expect(await enterTeamResultsTx(m.tx, input())).toMatchObject({ ok: true, completed: true });
    expect(m.calls.slice(-2)).toEqual(['round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}', OPEN_REQUESTS]);
  });

  it.each([
    ["a board of another round", "bX", { code: "boardPairingNotInRound", params: { boardPairingId: "bX" } }],
    ["a bye board", "bye1", { code: "cannotUpdateByeBoardResult" }],
  ])("INVALID: %s under the lock; nothing written", async (_label, boardPairingId, error) => {
    const m = mockTx("PAIRED", { "teamPairing.findMany": () => [match("NOT_PLAYED"), bye] });
    const out = await enterTeamResultsTx(m.tx, input({ boardResults: [{ boardPairingId, result: "DRAW" }] }));
    expect(out).toEqual({ ok: false, code: "INVALID", error });
    expect(m.calls).toEqual([LOCK, LOCKED_MATCHES]);
  });

  it("OVERRIDE_SEEN_UNDER_LOCK: an override the pre-read did not see; nothing written", async () => {
    const m = mockTx("IN_PROGRESS", { "teamPairing.findMany": () => [match("DRAW")] });
    expect(await enterTeamResultsTx(m.tx, input())).toEqual({ ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" });
    expect(m.calls).toEqual([LOCK, LOCKED_MATCHES]);
  });

  it("an override the pre-read saw: KO snapshot before the write, the block after the score", async () => {
    const block = { code: "KO_RESULT_LATER_ROUND" } as BlockInstance;
    ko.koOutcomeChangeBlock.mockResolvedValue(block);
    const m = mockTx("IN_PROGRESS", {
      "teamPairing.findMany": () => [match("DRAW")],
      "boardPairing.findMany": () => match("WHITE_WIN").boardPairings,
    });
    const out = await enterTeamResultsTx(m.tx, input({ overridesBefore: 1 }));
    expect(out).toEqual({ ok: false, code: "BLOCKED", block });
    expect(ko.snapshotKoOutcome).toHaveBeenCalledWith(expect.anything(), "r1");
    expect(m.calls.at(-1)).toMatch(/^teamPairing\.update /);
  });
});
