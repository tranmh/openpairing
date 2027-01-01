/**
 * POST /rounds/[n]/fill-random (docs/plans/arbiter-flexibility.md, Phase 6).
 *
 * The guard that protects real tournaments is tested hardest: a tournament
 * that is not a test copy answers the explained, never-overridable
 * FILL_RANDOM_NOT_TEST_COPY block whatever acknowledgement or legacy alias
 * the request carries, and nothing is read beyond the tournament row,
 * nothing written, nothing backed up.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (ns?: string) => (key: string, params?: Record<string, unknown>) =>
    `${ns ?? ""}.${key}${params && Object.keys(params).length ? JSON.stringify(params) : ""}`,
  ),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ type: "user", id: "u1" })),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn(async () => "b1"), createRestoreSafetyBackup: vi.fn(async () => "b2") }));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => undefined) }));

const apply = vi.hoisted(() => ({
  lockRoundForResultWrite: vi.fn(),
  applyIndividualResults: vi.fn(),
  applyTeamBoardResults: vi.fn(),
  recomputeAffectedTeamMatchScores: vi.fn(),
  loadRoundPairings: vi.fn(),
  loadRoundBoardPairings: vi.fn(),
  writeRoundStatus: vi.fn(),
}));
vi.mock("@/lib/results/apply", () => apply);

const db = vi.hoisted(() => ({
  tournament: { findUnique: vi.fn() },
  round: { findUnique: vi.fn() },
  pairing: { count: vi.fn() },
  boardPairing: { count: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db }));

const tx = vi.hoisted(() => ({
  pairing: { findMany: vi.fn() },
  teamPairing: { findMany: vi.fn() },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup, createRestoreSafetyBackup } from "@/lib/backup";
import { logAudit } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { POST } from "../route";

type Res = { status: number; body: Record<string, unknown> };
const params = (roundNumber = "1") => ({ params: Promise.resolve({ id: "t1", roundNumber }) });
function post(body?: unknown, query = "", roundNumber = "1"): Promise<Res> {
  return POST(
    new Request(`http://x/api/tournaments/t1/rounds/${roundNumber}/fill-random${query}`, {
      method: "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    params(roundNumber),
  ) as unknown as Promise<Res>;
}

const realTournament = { id: "t1", name: "Real Open", type: "SWISS", isTestCopy: false, koGamesPerMatch: 1 };
const testCopy = { ...realTournament, name: "Real Open (Test)", isTestCopy: true, testCopyOfId: "orig" };
const round = {
  id: "r1",
  status: "PAIRED",
  pairingSystem: "SWISS",
  koRoundIndex: null,
  koTiebreakStage: null,
  koBracketType: null,
  wamPhase: null,
};
const player = (id: string, rating: number) => ({
  id,
  ratingNational: rating,
  ratingInternational: 0,
  ratingNationalAtStart: null,
  ratingInternationalAtStart: null,
});
const game = (id: string, board: number, result = "NOT_PLAYED", black: string | null = "b") => ({
  id,
  boardNumber: board,
  result,
  koBracketSlot: null,
  koMatchNumber: null,
  whitePlayerId: `w${board}`,
  blackPlayerId: black ? `${black}${board}` : null,
  whitePlayer: player(`w${board}`, 2000),
  blackPlayer: black ? player(`${black}${board}`, 1900) : null,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  db.tournament.findUnique.mockResolvedValue(testCopy);
  db.round.findUnique.mockResolvedValue(round);
  db.pairing.count.mockResolvedValue(0);
  db.boardPairing.count.mockResolvedValue(0);
  db.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) => cb(tx));
  apply.lockRoundForResultWrite.mockResolvedValue("PAIRED");
  apply.loadRoundPairings.mockResolvedValue([]);
  apply.loadRoundBoardPairings.mockResolvedValue([]);
  tx.pairing.findMany.mockResolvedValue([game("g1", 1), game("g2", 2, "DRAW"), game("bye", 3, "BYE", null)]);
});

describe("fill-random on a real tournament: administrators, on their word", () => {
  const as = (role: string) =>
    vi.mocked(requireTournamentAccess).mockResolvedValue({ permission: "OWNER", session: { user: { id: "u1", role } } } as never);
  it.each([["ADMIN", {}, 409], ["ARBITER", { realTournament: true }, 409], ["ADMIN", { realTournament: true }, 200], ["SUPER_ADMIN", { realTournament: true }, 200]])("%s %o: %i", async (role, body, status) => {
    db.tournament.findUnique.mockResolvedValue(realTournament);
    as(role);
    expect((await post(body)).status).toBe(status);
    // A backup always comes first.
    expect(vi.mocked(createRestoreSafetyBackup).mock.calls).toEqual(status === 200 ? [["t1", "RESULT_OVERRIDDEN"]] : []);
  });
});

describe("fill-random on a real tournament: never for an arbiter", () => {
  const ALIASES: [string, unknown, string][] = [
    ["no acknowledgement", {}, ""],
    ["acknowledge: [code]", { acknowledge: ["FILL_RANDOM_NOT_TEST_COPY"] }, ""],
    ["?ack=code", undefined, "?ack=FILL_RANDOM_NOT_TEST_COPY"],
    ["?force=1", undefined, "?force=1"],
    ["breakGlass: true", { breakGlass: true }, ""],
    [
      "every ack at once",
      {
        acknowledge: [
          "FILL_RANDOM_NOT_TEST_COPY",
          "FORCE_COMPLETE_ROUND",
          "PREVIOUS_ROUND_INCOMPLETE",
          "TOURNAMENT_COMPLETED",
          "FIDE_MODE_LOCKED",
        ],
        breakGlass: true,
        overwrite: true,
      },
      "?ack=FILL_RANDOM_NOT_TEST_COPY,FORCE_COMPLETE_ROUND&force=1&manual=1",
    ],
    ["isTestCopy claimed in the body", { isTestCopy: true, test: true }, "?test=1"],
  ];

  test.each(ALIASES)("%s → 409 FILL_RANDOM_NOT_TEST_COPY, nothing read or written", async (_label, body, query) => {
    db.tournament.findUnique.mockResolvedValue(realTournament);
    const res = await post(body, query);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("FILL_RANDOM_NOT_TEST_COPY");
    expect(res.body.error).toBe("tournamentApi.fillRandomNotTestCopy");
    const block = res.body.block as Record<string, unknown>;
    expect(block).toMatchObject({ code: "FILL_RANDOM_NOT_TEST_COPY", overridable: false, ack: null, consequence: null });
    expect(block.reason).toContain("Real Open");
    expect(block.workarounds).toEqual([
      expect.objectContaining({ id: "createTestCopy", kind: "link", href: "/tournaments/t1?duplicate=test" }),
    ]);
    expect(db.round.findUnique).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test("the flag is read from the database row, nothing else", async () => {
    await post({});
    expect(db.tournament.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "t1" }, select: expect.objectContaining({ isTestCopy: true }) }),
    );
  });

  test("a missing tournament answers 404, not the block", async () => {
    db.tournament.findUnique.mockResolvedValue(null);
    const res = await post({});
    expect(res.status).toBe(404);
  });
});

describe("fill-random on a test copy", () => {
  test("fills the open games only, through the result writers, under the round lock; answers the seed", async () => {
    const res = await post({ seed: 1234, drawRate: 0 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ seed: 1234, filled: 1, roundNumber: 1 });
    expect(apply.lockRoundForResultWrite).toHaveBeenCalledWith(tx, "r1");
    // The lock comes before the games are read.
    expect(apply.lockRoundForResultWrite.mock.invocationCallOrder[0]).toBeLessThan(
      tx.pairing.findMany.mock.invocationCallOrder[0],
    );
    const writes = apply.applyIndividualResults.mock.calls[0][1] as { pairingId: string; result: string }[];
    expect(writes).toHaveLength(1);
    expect(writes[0].pairingId).toBe("g1");
    expect(["WHITE_WIN", "BLACK_WIN"]).toContain(writes[0].result);
    expect(apply.writeRoundStatus).toHaveBeenCalled();
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("same seed, same results", async () => {
    await post({ seed: 99 });
    const first = apply.applyIndividualResults.mock.calls[0][1];
    vi.clearAllMocks();
    db.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) => cb(tx));
    apply.lockRoundForResultWrite.mockResolvedValue("PAIRED");
    await post({ seed: 99 });
    expect(apply.applyIndividualResults.mock.calls[0][1]).toEqual(first);
  });

  test("without a seed, one is drawn and answered", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(typeof res.body.seed).toBe("number");
  });

  test("audited as a result entry with the random-fill parameters (no new audit type)", async () => {
    await post({ seed: 5, drawRate: 0.2 });
    const entry = vi.mocked(logAudit).mock.calls[0][0] as { type: string; meta: Record<string, unknown> };
    expect(entry.type).toBe("RESULT_ENTERED");
    expect(entry.meta).toMatchObject({ roundNumber: 1, count: 1, randomFill: { seed: 5, drawRate: 0.2, overwrite: false } });
  });

  test("overwrite replaces entered results after an auto-backup, audited as an override", async () => {
    db.pairing.count.mockResolvedValue(1);
    await post({ seed: 5, overwrite: true });
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "RESULT_OVERRIDDEN", 1);
    const writes = apply.applyIndividualResults.mock.calls[0][1] as { pairingId: string }[];
    expect(writes.map((w) => w.pairingId)).toEqual(["g1", "g2"]);
    expect((vi.mocked(logAudit).mock.calls[0][0] as { type: string }).type).toBe("RESULT_OVERRIDDEN");
  });

  test("an override only the lock shows (no backup taken) answers 409, nothing written", async () => {
    db.pairing.count.mockResolvedValue(0);
    const res = await post({ seed: 5, overwrite: true });
    expect(res.status).toBe(409);
    expect(apply.applyIndividualResults).not.toHaveBeenCalled();
  });

  test("a round deleted while waiting for the lock answers 404", async () => {
    apply.lockRoundForResultWrite.mockResolvedValue(null);
    const res = await post({ seed: 1 });
    expect(res.status).toBe(404);
  });

  test("a completed round answers 400 (reopen first), as result entry does", async () => {
    db.round.findUnique.mockResolvedValue({ ...round, status: "COMPLETED" });
    const res = await post({ seed: 1 });
    expect(res.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("a round completed while waiting for the lock answers 400", async () => {
    apply.lockRoundForResultWrite.mockResolvedValue("COMPLETED");
    const res = await post({ seed: 1 });
    expect(res.status).toBe(400);
    expect(apply.applyIndividualResults).not.toHaveBeenCalled();
  });

  test("an unpaired round answers 400", async () => {
    db.round.findUnique.mockResolvedValue({ ...round, status: "PENDING" });
    expect((await post({})).status).toBe(400);
  });

  test("invalid options answer 400 with details", async () => {
    const res = await post({ drawRate: 2 });
    expect(res.status).toBe(400);
    expect(res.body.details).toBeDefined();
  });

  test("a missing round answers 404", async () => {
    db.round.findUnique.mockResolvedValue(null);
    expect((await post({})).status).toBe(404);
  });

  test("knockout: no match ends level by default, even with drawRate 1; avoidTies: false allows it", async () => {
    db.tournament.findUnique.mockResolvedValue({ ...testCopy, type: "KNOCKOUT" });
    db.round.findUnique.mockResolvedValue({ ...round, pairingSystem: "KNOCKOUT", koRoundIndex: 1 });
    tx.pairing.findMany.mockResolvedValue([
      { ...game("k1", 1), koBracketSlot: 1, koMatchNumber: 1 },
      { ...game("k2", 2), koBracketSlot: 2, koMatchNumber: 1 },
    ]);
    await post({ seed: 8, drawRate: 1 });
    let writes = apply.applyIndividualResults.mock.calls[0][1] as { result: string }[];
    expect(writes).toHaveLength(2);
    expect(writes.some((w) => w.result === "DRAW")).toBe(false);

    apply.applyIndividualResults.mockClear();
    await post({ seed: 8, drawRate: 1, avoidTies: false });
    writes = apply.applyIndividualResults.mock.calls[0][1] as { result: string }[];
    expect(writes.every((w) => w.result === "DRAW")).toBe(true);
  });

  test("a knockout stage of a pipeline (tournament type Swiss) avoids ties too", async () => {
    db.round.findUnique.mockResolvedValue({ ...round, pairingSystem: "KNOCKOUT", koRoundIndex: 1 });
    tx.pairing.findMany.mockResolvedValue([{ ...game("k1", 1), koBracketSlot: 1, koMatchNumber: 1 }]);
    await post({ seed: 8, drawRate: 1 });
    expect((apply.applyIndividualResults.mock.calls[0][1] as { result: string }[])[0].result).not.toBe("DRAW");
  });

  test("team: every open board, the match score recomputed from the boards", async () => {
    db.tournament.findUnique.mockResolvedValue({ ...testCopy, type: "SWISS_TEAM" });
    const board = (id: string, n: number, white: string, black: string | null, result = "NOT_PLAYED") => ({
      id,
      boardNumber: n,
      result,
      whitePlayerId: white,
      blackPlayerId: black,
      whitePlayer: player(white, 2000),
      blackPlayer: black ? player(black, 2000) : null,
    });
    const teamPairings = [
      {
        id: "tp1",
        koBracketSlot: null,
        koMatchNumber: null,
        homeTeamId: "H",
        awayTeamId: "A",
        homeTeam: { members: [{ playerId: "h1" }, { playerId: "h2" }] },
        awayTeam: { members: [{ playerId: "a1" }, { playerId: "a2" }] },
        boardPairings: [board("bp1", 1, "h1", "a1"), board("bp2", 2, "a2", "h2"), board("bp3", 3, "h3", null, "WHITE_WIN_FORFEIT")],
      },
    ];
    tx.teamPairing.findMany.mockResolvedValue(teamPairings);
    const res = await post({ seed: 3 });
    expect(res.status).toBe(200);
    const writes = apply.applyTeamBoardResults.mock.calls[0][1] as { boardPairingId: string }[];
    expect(writes.map((w) => w.boardPairingId)).toEqual(["bp1", "bp2"]);
    expect(apply.recomputeAffectedTeamMatchScores).toHaveBeenCalledWith(tx, teamPairings, writes);
    expect(apply.applyIndividualResults).not.toHaveBeenCalled();
  });
});

/** Final review, finding 9: the round-status rule reads the round's own system. */
describe("fill-random — the round status of a knockout stage of a Swiss pipeline", () => {
  test("a 2–0 in a best of three completes the round", async () => {
    db.tournament.findUnique.mockResolvedValue({ ...testCopy, koGamesPerMatch: 3 });
    db.round.findUnique.mockResolvedValue({ ...round, pairingSystem: "KNOCKOUT", koRoundIndex: 1 });
    tx.pairing.findMany.mockResolvedValue([]);
    apply.loadRoundPairings.mockResolvedValue([
      { ...game("k1", 1, "WHITE_WIN"), whitePlayerId: "A", blackPlayerId: "B", koBracketSlot: 1, koMatchNumber: 1 },
      { ...game("k2", 1, "BLACK_WIN"), whitePlayerId: "B", blackPlayerId: "A", koBracketSlot: 1, koMatchNumber: 2 },
      { ...game("k3", 1, "NOT_PLAYED"), whitePlayerId: "A", blackPlayerId: "B", koBracketSlot: 1, koMatchNumber: 3 },
    ]);
    const res = await post({ seed: 1 });
    expect(res.status).toBe(200);
    expect(apply.writeRoundStatus).toHaveBeenCalledWith(expect.anything(), "r1", "COMPLETED");
  });
});
