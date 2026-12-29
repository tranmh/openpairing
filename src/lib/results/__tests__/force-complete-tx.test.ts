import { describe, it, expect } from "vitest";
import type { Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import { TOURNAMENT_TYPES, isTeamTournament } from "@/lib/tournament-types";
import { forceCompleteBlock, forceCompleteNeedsAck, forceCompleteTournament } from "../force-complete";
import { forceCompleteRoundTx } from "../force-complete-tx";

describe("forceCompleteTournament", () => {
  it("the tournament as read", () => {
    for (const type of TOURNAMENT_TYPES) {
      const t = { type, koGamesPerMatch: 3 };
      expect(forceCompleteTournament(t)).toBe(t);
    }
  });
  it("a missing row: a single-game Swiss", () => {
    expect(forceCompleteTournament(null)).toEqual({ type: "SWISS", koGamesPerMatch: 1 });
  });
});

describe("forceCompleteNeedsAck", () => {
  it.each<[number, string[], boolean]>([
    [0, [], false],
    [0, ["FORCE_COMPLETE_ROUND"], false],
    [1, [], true],
    [3, ["OTHER_BLOCK"], true],
    [3, ["FORCE_COMPLETE_ROUND"], false],
  ])("%i open games, acks %j → %s", (open, acks, expected) => {
    expect(forceCompleteNeedsAck(open, new Set(acks))).toBe(expected);
  });
});

describe("forceCompleteBlock", () => {
  it("names the round, the open games and the translated result", () => {
    expect(forceCompleteBlock(4, 2, "0–0 (forfeit)")).toEqual({
      code: "FORCE_COMPLETE_ROUND",
      error: { ns: "tournamentApi", key: "roundForceCompleteNeedsAck", params: { roundNumber: 4 } },
      params: { roundNumber: 4, openGames: 2, result: "0–0 (forfeit)" },
    });
  });
});

/** A transaction double: the round lock answers `locked`; reads answer from `answers`; calls are logged. */
/** Team leagues: the open postponement requests of the round, read after its status (closed when decided). */
const OPEN_REQUESTS =
  'postponementRequest.findMany {"where":{"teamPairing":{"roundId":"r1"},"status":{"in":["REQUESTED","CONSENTED","DECLINED"]}},"select":{"id":true,"teamPairing":{"select":{"reportStatus":true,"boardPairings":{"select":{"result":true,"blackPlayerId":true}}}}}}';

function mockTx(locked: RoundStatus | null, answers: Record<string, (arg: unknown) => unknown> = {}) {
  const calls: string[] = [];
  const tx = new Proxy(
    {},
    {
      get: (_t, model: string) =>
        model === "$queryRaw"
          ? async () => {
              calls.push("lock");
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

const game = (id: string, result: string, blackPlayerId: string | null = `b-${id}`) => ({
  id,
  result,
  whitePlayerId: `w-${id}`,
  blackPlayerId,
  boardNumber: 1,
  koBracketSlot: null,
  koMatchNumber: null,
});

const match = (b1: string) => ({
  id: "tp1",
  awayTeamId: "away",
  boardPairings: [{ id: "bp1", result: b1, whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true }],
  homeTeam: { members: [{ playerId: "h1" }] },
  awayTeam: { members: [{ playerId: "a1" }] },
});

function input(type: TournamentType, acks: string[] = ["FORCE_COMPLETE_ROUND"]) {
  const tournament = { type, koGamesPerMatch: 1 };
  return {
    round: { id: "r1", koTiebreakStage: null, stagePairingSystem: null },
    roundNumber: 2,
    team: isTeamTournament(type),
    tournament,
    individualTournament: forceCompleteTournament(tournament),
    forcedResult: "DOUBLE_FORFEIT" as const,
    acks: new Set(acks),
    resultLabel: "0–0",
  };
}

describe("forceCompleteRoundTx", () => {
  it.each<[RoundStatus | null, string]>([
    [null, "ROUND_GONE"],
    ["COMPLETED", "ROUND_COMPLETED"],
  ])("a round %s under the lock refuses before any other statement", async (status, code) => {
    const m = mockTx(status);
    expect(await forceCompleteRoundTx(m.tx, input("SWISS"))).toEqual({ ok: false, code });
    expect(m.calls).toEqual(["lock"]);
  });

  // Every type: one open game / board is forced, the round completes.
  for (const type of TOURNAMENT_TYPES) {
    it(`${type}: forces the open game and completes the round`, async () => {
      const team = isTeamTournament(type);
      let forced = false;
      const m = mockTx("IN_PROGRESS", {
        "pairing.findMany": () => [game("p1", forced ? "DOUBLE_FORFEIT" : "NOT_PLAYED")],
        "pairing.update": () => {
          forced = true;
        },
        "teamPairing.findMany": () => [match("NOT_PLAYED")],
        "boardPairing.findMany": () => match("DOUBLE_FORFEIT").boardPairings,
        "round.findUnique": () => ({ status: "COMPLETED" }),
      });
      const out = await forceCompleteRoundTx(m.tx, input(type));
      expect(out).toEqual({
        ok: true,
        lockedStatus: "IN_PROGRESS",
        afterStatus: "COMPLETED",
        forcedIds: [team ? "bp1" : "p1"],
      });
      expect(m.calls).toContain(
        team
          ? 'boardPairing.update {"where":{"id":"bp1"},"data":{"result":"DOUBLE_FORFEIT"}}'
          : 'pairing.update {"where":{"id":"p1"},"data":{"result":"DOUBLE_FORFEIT"}}',
      );
      expect(m.calls.slice(team ? -3 : -2)).toEqual([
        'round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}',
        // Team leagues: the round's open postponement requests (closed when decided).
        ...(team ? [OPEN_REQUESTS] : []),
        'round.findUnique {"where":{"id":"r1"},"select":{"status":true}}',
      ]);
    });
  }

  it("individual: the statements in order", async () => {
    const m = mockTx("IN_PROGRESS", {
      "pairing.findMany": () => [game("p1", "NOT_PLAYED"), game("p2", "DRAW"), game("bye", "BYE", null)],
      "round.findUnique": () => null,
    });
    const out = await forceCompleteRoundTx(m.tx, input("SWISS"));
    // The row gone after the writes: the locked status stands in.
    expect(out).toMatchObject({ ok: true, afterStatus: "IN_PROGRESS", forcedIds: ["p1"] });
    expect(m.calls).toEqual([
      "lock",
      'pairing.findMany {"where":{"roundId":"r1"}}',
      'pairing.update {"where":{"id":"p1"},"data":{"result":"DOUBLE_FORFEIT"}}',
      'pairing.findMany {"where":{"roundId":"r1"}}',
      'round.findUnique {"where":{"id":"r1"},"select":{"status":true}}',
    ]);
  });

  it("team: the statements in order", async () => {
    const m = mockTx("PAIRED", {
      "teamPairing.findMany": () => [match("NOT_PLAYED")],
      "boardPairing.findMany": () => match("DOUBLE_FORFEIT").boardPairings,
      "round.findUnique": () => ({ status: "COMPLETED" }),
    });
    await forceCompleteRoundTx(m.tx, input("SWISS_TEAM"));
    expect(m.calls).toEqual([
      "lock",
      'teamPairing.findMany {"where":{"roundId":"r1"},"include":{"boardPairings":true,' +
        '"homeTeam":{"include":{"members":{"select":{"playerId":true}}}},' +
        '"awayTeam":{"include":{"members":{"select":{"playerId":true}}}}}}',
      'boardPairing.update {"where":{"id":"bp1"},"data":{"result":"DOUBLE_FORFEIT"}}',
      'boardPairing.findMany {"where":{"teamPairingId":"tp1"}}',
      'teamPairing.update {"where":{"id":"tp1"},"data":{"homeScore":0,"awayScore":0}}',
      'boardPairing.findMany {"where":{"teamPairing":{"roundId":"r1"}}}',
      'round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}',
      OPEN_REQUESTS,
      'round.findUnique {"where":{"id":"r1"},"select":{"status":true}}',
    ]);
  });

  it.each<TournamentType>(["SWISS", "SWISS_TEAM"])(
    "%s: a game open under the lock that nobody accepted is the block; nothing written",
    async (type) => {
      const m = mockTx("IN_PROGRESS", {
        "pairing.findMany": () => [game("p1", "NOT_PLAYED")],
        "teamPairing.findMany": () => [match("NOT_PLAYED")],
      });
      const out = await forceCompleteRoundTx(m.tx, input(type, []));
      expect(out).toEqual({ ok: false, code: "BLOCKED", block: forceCompleteBlock(2, 1, "0–0") });
      expect(m.calls).toHaveLength(2);
    },
  );

  it("no open game and no ack: only the status is recomputed", async () => {
    const m = mockTx("IN_PROGRESS", {
      "pairing.findMany": () => [game("p1", "DRAW")],
      "round.findUnique": () => ({ status: "COMPLETED" }),
    });
    const out = await forceCompleteRoundTx(m.tx, input("ROUND_ROBIN", []));
    expect(out).toMatchObject({ ok: true, forcedIds: [] });
    expect(m.calls).toContain('round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}');
  });
});
