import { describe, it, expect, beforeEach } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import {
  applyDisputeFinalResult,
  applyIndividualResults,
  applyLineupUpdates,
  applyTeamBoardResults,
  loadRoundBoardPairings,
  loadRoundPairings,
  lockRoundForResultWrite,
  recomputeAffectedTeamMatchScores,
  writeRoundStatus,
} from "../apply";

function dateless(this: Record<string, unknown>, key: string, value: unknown) {
  return this[key] instanceof Date ? "<Date>" : value;
}

/** A minimal transaction double: logs `<model>.<method> <arg>` and answers from `answers`. */
function mockTx(answers: Record<string, (arg: unknown) => unknown> = {}) {
  const calls: string[] = [];
  const tx = new Proxy(
    {},
    {
      get: (_t, model: string) =>
        model === "$queryRaw"
          ? async (strings: TemplateStringsArray, ...values: unknown[]) => {
              calls.push(`$queryRaw ${strings.join("?").replace(/\s+/g, " ").trim()} ${JSON.stringify(values)}`);
              return [];
            }
          : new Proxy(
          {},
          {
            get: (_m, method: string) => async (arg: unknown) => {
              calls.push(`${model}.${method} ${JSON.stringify(arg, dateless)}`);
              return answers[`${model}.${method}`]?.(arg);
            },
          },
        ),
    },
  ) as unknown as Prisma.TransactionClient;
  return { tx, calls };
}

let m: ReturnType<typeof mockTx>;
beforeEach(() => {
  m = mockTx();
});

describe("applyIndividualResults", () => {
  it("updates each pairing in request order (duplicates included)", async () => {
    await applyIndividualResults(m.tx, [
      { pairingId: "p2", result: "DRAW" },
      { pairingId: "p1", result: "WHITE_WIN" },
      { pairingId: "p2", result: "BLACK_WIN" },
    ]);
    expect(m.calls).toEqual([
      'pairing.update {"where":{"id":"p2"},"data":{"result":"DRAW"}}',
      'pairing.update {"where":{"id":"p1"},"data":{"result":"WHITE_WIN"}}',
      'pairing.update {"where":{"id":"p2"},"data":{"result":"BLACK_WIN"}}',
    ]);
  });

  it("writes nothing for no results", async () => {
    await applyIndividualResults(m.tx, []);
    expect(m.calls).toEqual([]);
  });
});

describe("applyTeamBoardResults", () => {
  it("updates each board in request order", async () => {
    await applyTeamBoardResults(m.tx, [
      { boardPairingId: "b1", result: "DRAW" },
      { boardPairingId: "b2", result: "WHITE_WIN_FORFEIT" },
    ]);
    expect(m.calls).toEqual([
      'boardPairing.update {"where":{"id":"b1"},"data":{"result":"DRAW"}}',
      'boardPairing.update {"where":{"id":"b2"},"data":{"result":"WHITE_WIN_FORFEIT"}}',
    ]);
  });
});

describe("applyLineupUpdates", () => {
  it("updates both colours of each board in request order", async () => {
    await applyLineupUpdates(m.tx, [
      { boardPairingId: "b2", whitePlayerId: "w2", blackPlayerId: "x2" },
      { boardPairingId: "b1", whitePlayerId: "w1", blackPlayerId: "x1" },
    ]);
    expect(m.calls).toEqual([
      'boardPairing.update {"where":{"id":"b2"},"data":{"whitePlayerId":"w2","blackPlayerId":"x2"}}',
      'boardPairing.update {"where":{"id":"b1"},"data":{"whitePlayerId":"w1","blackPlayerId":"x1"}}',
    ]);
  });
});

describe("recomputeAffectedTeamMatchScores", () => {
  it("re-reads the match's boards, then stores the score from the home side", async () => {
    m = mockTx({
      "boardPairing.findMany": () => [
        { result: "WHITE_WIN", whitePlayerId: "h1", blackPlayerId: "a1" },
        { result: "WHITE_WIN", whitePlayerId: "a2", blackPlayerId: "h2" },
        { result: "DRAW", whitePlayerId: "h3", blackPlayerId: "a3" },
        { result: "NOT_PLAYED", whitePlayerId: "a4", blackPlayerId: "h4" },
      ],
    });
    const home = { members: ["h1", "h2", "h3", "h4"].map((playerId) => ({ playerId })) };
    await recomputeAffectedTeamMatchScores(
      m.tx,
      [{ id: "tp1", boardPairings: [{ id: "bp1" }], homeTeam: home }],
      [{ boardPairingId: "bp1" }],
    );
    expect(m.calls).toEqual([
      'boardPairing.findMany {"where":{"teamPairingId":"tp1"}}',
      'teamPairing.update {"where":{"id":"tp1"},"data":{"homeScore":1.5,"awayScore":1.5}}',
    ]);
  });

  it("FINDING-15: a board counts for the side recorded on it, not the roster after a change", async () => {
    m = mockTx({
      "boardPairing.findMany": () => [
        // h1 won board 1 for the home team, then left the home roster (now on the away roster).
        { result: "WHITE_WIN", whitePlayerId: "h1", blackPlayerId: "a1", whiteIsHome: true },
        { result: "DRAW", whitePlayerId: "a2", blackPlayerId: "h2", whiteIsHome: false },
      ],
    });
    await recomputeAffectedTeamMatchScores(
      m.tx,
      [
        {
          id: "tp1",
          boardPairings: [{ id: "bp2" }],
          homeTeam: { members: [{ playerId: "h2" }] },
          awayTeam: { members: [{ playerId: "h1" }, { playerId: "a1" }, { playerId: "a2" }] },
        },
      ],
      [{ boardPairingId: "bp2" }],
    );
    expect(m.calls).toEqual([
      'boardPairing.findMany {"where":{"teamPairingId":"tp1"}}',
      'teamPairing.update {"where":{"id":"tp1"},"data":{"homeScore":1.5,"awayScore":0.5}}',
    ]);
  });

  const teamPairings = [
    { id: "tpA", boardPairings: [{ id: "a1" }, { id: "a2" }], homeTeam: { members: [{ playerId: "hA" }] } },
    { id: "tpB", boardPairings: [{ id: "b1" }], homeTeam: { members: [{ playerId: "hB" }] } },
    { id: "tpC", boardPairings: [{ id: "c1" }], homeTeam: { members: [{ playerId: "hC" }] } },
  ];

  it("recomputes each touched match once, in order of first appearance", async () => {
    m = mockTx({ "boardPairing.findMany": () => [] });
    await recomputeAffectedTeamMatchScores(m.tx, teamPairings, [
      { boardPairingId: "b1" },
      { boardPairingId: "a2" },
      { boardPairingId: "a1" },
      { boardPairingId: "unknown" },
    ]);
    expect(m.calls).toEqual([
      'boardPairing.findMany {"where":{"teamPairingId":"tpB"}}',
      'teamPairing.update {"where":{"id":"tpB"},"data":{"homeScore":0,"awayScore":0}}',
      'boardPairing.findMany {"where":{"teamPairingId":"tpA"}}',
      'teamPairing.update {"where":{"id":"tpA"},"data":{"homeScore":0,"awayScore":0}}',
    ]);
  });

  it("does nothing when no board belongs to a match", async () => {
    await recomputeAffectedTeamMatchScores(m.tx, teamPairings, [{ boardPairingId: "zz" }]);
    expect(m.calls).toEqual([]);
  });
});

describe("round readers", () => {
  it("loadRoundPairings reads the round's games", async () => {
    await loadRoundPairings(m.tx, "r1");
    expect(m.calls).toEqual(['pairing.findMany {"where":{"roundId":"r1"}}']);
  });

  it("loadRoundBoardPairings reads the round's boards through the team pairing", async () => {
    await loadRoundBoardPairings(m.tx, "r1");
    expect(m.calls).toEqual(['boardPairing.findMany {"where":{"teamPairing":{"roundId":"r1"}}}']);
  });
});

describe("writeRoundStatus", () => {
  it("writes a decided status", async () => {
    await writeRoundStatus(m.tx, "r1", "COMPLETED");
    await writeRoundStatus(m.tx, "r1", "IN_PROGRESS");
    expect(m.calls).toEqual([
      'round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}',
      'round.update {"where":{"id":"r1"},"data":{"status":"IN_PROGRESS"}}',
    ]);
  });

  it("writes nothing for null", async () => {
    await writeRoundStatus(m.tx, "r1", null);
    expect(m.calls).toEqual([]);
  });
});

describe("lockRoundForResultWrite", () => {
  // Concurrent result writers on the same round must not each derive the
  // round status from a snapshot without the other's write (write skew):
  // every result transaction first takes the round row lock that its own
  // `round.update` would take anyway (FOR NO KEY UPDATE), just earlier.
  it("takes a FOR NO KEY UPDATE row lock on the round and reads its status, nothing else", async () => {
    await lockRoundForResultWrite(m.tx, "r1");
    expect(m.calls).toEqual([
      '$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR NO KEY UPDATE ["r1"]',
    ]);
  });
});

describe("applyDisputeFinalResult", () => {
  const individual = {
    pairingId: "p1",
    boardPairingId: null,
    raisedByPlayerId: "pl1",
    boardPairing: null,
  };
  const team = {
    pairingId: null,
    boardPairingId: "bp1",
    raisedByPlayerId: "pl1",
    boardPairing: { teamPairingId: "tp1", teamPairing: { roundId: "r1" } },
  };

  // The caller (dispute PATCH) takes the round lock as the first statement
  // of its transaction; the writer itself takes none.
  // Decision D7-7: the individual path decides the round status too.
  it("individual game: result, highlights, then the round status from its games; no lock", async () => {
    m = mockTx({
      "pairing.findUnique": () => ({ roundId: "r1" }),
      "round.findUnique": () => ({ status: "COMPLETED", tournamentId: "t1", stageId: null, pairingSystem: null }),
      "tournament.findUnique": () => ({ type: "SWISS", koGamesPerMatch: 1 }),
      "pairing.findMany": () => [{ result: "NOT_PLAYED", whitePlayerId: "a", blackPlayerId: "b", boardNumber: 1, koBracketSlot: null, koMatchNumber: null }],
    });
    expect(await applyDisputeFinalResult(m.tx, individual, "NOT_PLAYED")).toBe(false);
    expect(m.calls).toEqual([
      'pairing.update {"where":{"id":"p1"},"data":{"result":"NOT_PLAYED"}}',
      'highlight.updateMany {"where":{"playerId":"pl1","revokedAt":null},"data":{"revokedAt":"<Date>"}}',
      'pairing.findUnique {"where":{"id":"p1"},"select":{"roundId":true}}',
      'round.findUnique {"where":{"id":"r1"},"select":{"status":true,"tournamentId":true,"stageId":true,"pairingSystem":true,"koRoundIndex":true,"koTiebreakStage":true,"koBracketType":true,"wamPhase":true}}',
      'tournament.findUnique {"where":{"id":"t1"},"select":{"type":true,"koGamesPerMatch":true,"koRoundGames":true,"koTotalRounds":true,"koPlayAllGames":true,"matchSections":true,"koRoundSections":true}}',
      'pairing.findMany {"where":{"roundId":"r1"}}',
      'round.update {"where":{"id":"r1"},"data":{"status":"IN_PROGRESS"}}',
    ]);
  });

  it("individual game whose row is gone: no round read, no status", async () => {
    m = mockTx({ "pairing.findUnique": () => null });
    expect(await applyDisputeFinalResult(m.tx, individual, "DRAW")).toBe(false);
    expect(m.calls.some((c) => c.startsWith("round."))).toBe(false);
  });

  it("team board: result, highlights, team pairing, its boards, score, round boards, round, status; no lock", async () => {
    m = mockTx({
      "teamPairing.findMany": () => [{ id: "tp1", boardPairings: [], homeTeam: { members: [{ playerId: "h1" }] } }],
      "boardPairing.findMany": (arg) =>
        (arg as { where: Record<string, unknown> }).where.teamPairingId
          ? [{ result: "WHITE_WIN", whitePlayerId: "h1", blackPlayerId: "a1" }]
          : [{ result: "WHITE_WIN", blackPlayerId: "a1" }],
      "round.findUnique": () => ({ status: "IN_PROGRESS" }),
    });
    await applyDisputeFinalResult(m.tx, team, "WHITE_WIN");
    expect(m.calls).toEqual([
      'boardPairing.update {"where":{"id":"bp1"},"data":{"result":"WHITE_WIN"}}',
      'highlight.updateMany {"where":{"playerId":"pl1","revokedAt":null},"data":{"revokedAt":"<Date>"}}',
      'teamPairing.findMany {"where":{"id":"tp1"},"include":{"boardPairings":true,"homeTeam":{"include":{"members":{"select":{"playerId":true}}}},"awayTeam":{"include":{"members":{"select":{"playerId":true}}}}}}',
      'boardPairing.findMany {"where":{"teamPairingId":"tp1"}}',
      'teamPairing.update {"where":{"id":"tp1"},"data":{"homeScore":1,"awayScore":0}}',
      'boardPairing.findMany {"where":{"teamPairing":{"roundId":"r1"}}}',
      // Phase 4 review M1: the league flags ride on the round read (no extra query).
      'round.findUnique {"where":{"id":"r1"},"select":{"status":true,"tournament":{"select":{"type":true,"leagueLineups":true,"leagueStrikeWithdrawnPercent":true}}}}',
      'round.update {"where":{"id":"r1"},"data":{"status":"COMPLETED"}}',
    ]);
  });

  it("team board whose team pairing is gone: no score write, status still decided", async () => {
    m = mockTx({
      "teamPairing.findMany": () => [],
      "boardPairing.findMany": () => [{ result: "NOT_PLAYED", blackPlayerId: "a1" }],
      "round.findUnique": () => ({ status: "IN_PROGRESS" }),
    });
    await applyDisputeFinalResult(m.tx, team, "NOT_PLAYED");
    expect(m.calls.map((c) => c.split(" ")[0])).toEqual([
      "boardPairing.update",
      "highlight.updateMany",
      "teamPairing.findMany",
      "boardPairing.findMany",
      "round.findUnique",
    ]);
  });

  it("a board dispute without its loaded relation writes nothing", async () => {
    await applyDisputeFinalResult(m.tx, { ...team, boardPairing: null }, "DRAW");
    expect(m.calls).toEqual([]);
  });
});
