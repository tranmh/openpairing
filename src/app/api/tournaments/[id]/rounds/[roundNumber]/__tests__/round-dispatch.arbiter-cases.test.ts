/**
 * The round an arbiter has open, through GET / PATCH / DELETE
 * `/api/tournaments/[id]/rounds/[roundNumber]` (A24): what each of the seven
 * tournament types does with a result body, a lineup body, a reopen and a
 * round beyond the last one, and how the refusals of the transaction (round
 * deleted meanwhile, completed meanwhile, a result entered meanwhile, an
 * explained block) reach the browser.
 *
 * The transaction bodies (src/lib/results/entry.ts, rounds/reopen.ts,
 * rounds/lineup.ts) are stubbed: their own tests cover the writes. Here the
 * route's dispatch and answers are pinned.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
      headers: new Headers(),
    })),
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
  getLocale: vi.fn(async () => "en"),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async (permission: string) =>
    permission === "OPERATIONS"
      ? { body: { error: "requiresFullAccess" }, status: 403, headers: new Headers() }
      : null,
  ),
}));
vi.mock("@/lib/backup", () => ({ createAutoBackup: vi.fn() }));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(),
  userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
}));
vi.mock("@/lib/tournament-status", () => ({ syncTournamentStatus: vi.fn(async () => null) }));
vi.mock("@/lib/push/next-round", () => ({ fireNextRoundPaired: vi.fn() }));
vi.mock("@/lib/push/change", () => ({
  snapshotRoundPush: vi.fn(async () => null),
  fireRoundChanged: vi.fn(),
}));
vi.mock("@/lib/results/round-system", () => ({ loadStagePairingSystem: vi.fn(async () => null) }));
vi.mock("@/lib/rounds/load-round", () => ({
  loadRound: vi.fn(),
  scoresBeforeForRound: vi.fn(async () => ({ scoresBefore: { p1: 1.5 } })),
}));
vi.mock("@/lib/results/entry", () => ({
  enterIndividualResultsTx: vi.fn(),
  enterTeamResultsTx: vi.fn(),
  TEAM_RESULT_PAIRING_INCLUDE: {},
  LINEUP_PAIRING_INCLUDE: {},
}));
vi.mock("@/lib/rounds/reopen", () => ({ reopenRoundTx: vi.fn() }));
vi.mock("@/lib/rounds/lineup", async (orig) => ({
  ...(await orig<typeof import("@/lib/rounds/lineup")>()),
  editLineupTx: vi.fn(),
}));
vi.mock("@/lib/results/validate", async (orig) => ({
  ...(await orig<typeof import("@/lib/results/validate")>()),
  validateTeamBoardResults: vi.fn(() => null),
  validateLineupUpdates: vi.fn(() => null),
}));

const tournamentFindUnique = vi.fn();
const roundFindUnique = vi.fn();
const transaction = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    teamPairing: { findMany: vi.fn(async () => []) },
    boardPairing: { findMany: vi.fn(async () => []) },
    $transaction: (...a: unknown[]) => transaction(...a),
  },
}));

import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { loadRound } from "@/lib/rounds/load-round";
import { enterIndividualResultsTx, enterTeamResultsTx } from "@/lib/results/entry";
import { reopenRoundTx } from "@/lib/rounds/reopen";
import { editLineupTx } from "@/lib/rounds/lineup";
import { validateLineupUpdates } from "@/lib/results/validate";
import { logAudit } from "@/lib/audit";
import { createAutoBackup } from "@/lib/backup";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { GET, PATCH, DELETE } from "../route";

type Res = { body: Record<string, unknown> & { error?: string; code?: string }; status: number };

const INDIVIDUAL = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const;
const TEAM = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const ALL = [...INDIVIDUAL, ...TEAM] as const;

const pairings = [
  { id: "g1", whitePlayerId: "p1", blackPlayerId: "p2", result: "NOT_PLAYED" },
  { id: "g2", whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
  { id: "bye", whitePlayerId: "p5", blackPlayerId: null, result: "BYE" },
];

function round(status: string, extra: Record<string, unknown> = {}) {
  return { id: "r3", roundNumber: 3, status, koTiebreakStage: null, stageId: null, pairings, ...extra };
}

function req(method: string, body?: unknown, raw?: string) {
  return new Request("http://localhost/api/tournaments/t1/rounds/3", {
    method,
    ...(raw !== undefined || body !== undefined
      ? { body: raw ?? JSON.stringify(body), headers: { "Content-Type": "application/json" } }
      : {}),
  });
}
const params = (roundNumber = "3") => ({ params: Promise.resolve({ id: "t1", roundNumber }) });

const patch = async (body?: unknown, raw?: string) => (await PATCH(req("PATCH", body, raw), params())) as unknown as Res;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  vi.mocked(requireTournamentReadAccess).mockResolvedValue({
    access: "READ_ONLY",
    session: { user: { id: "u2" } },
  } as never);
  tournamentFindUnique.mockResolvedValue({ type: "SWISS", koGamesPerMatch: 1 });
  roundFindUnique.mockResolvedValue(round("IN_PROGRESS"));
  transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb({}));
  vi.mocked(loadRound).mockResolvedValue({ id: "r3", roundNumber: 3, stageId: null, pairings: [] } as never);
  vi.mocked(enterIndividualResultsTx).mockResolvedValue({ ok: true, overrideCount: 0, changes: [], completed: false } as never);
  vi.mocked(enterTeamResultsTx).mockResolvedValue({ ok: true, overrideCount: 0, changes: [], completed: false } as never);
  vi.mocked(reopenRoundTx).mockResolvedValue({ ok: true } as never);
  vi.mocked(editLineupTx).mockResolvedValue({ ok: true } as never);
});

describe("GET a round", () => {
  it("a round beyond the last one → 404 roundNotFound", async () => {
    vi.mocked(loadRound).mockResolvedValue(null as never);
    const res = (await GET(req("GET"), params("42"))) as unknown as Res;
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("roundNotFound");
    expect(loadRound).toHaveBeenCalledWith("t1", 42, { teamMatches: true });
  });

  it("a foreign arbiter reads the round with the scores before it (standings at the start of the round)", async () => {
    const res = (await GET(req("GET"), params("3"))) as unknown as Res;
    expect(res.status).toBe(200);
    expect(res.body.id).toBe("r3");
    expect(res.body.scoresBefore).toEqual({ p1: 1.5 });
    expect(requireTournamentAccess).not.toHaveBeenCalled();
  });

  it("leading zeros address the same round (\"03\" is round 3)", async () => {
    await GET(req("GET"), params("03"));
    expect(loadRound).toHaveBeenCalledWith("t1", 3, { teamMatches: true });
  });
});

describe("PATCH — a round that does not exist", () => {
  it.each(ALL)("%s: round beyond the last → 404 roundNotFound, nothing written", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    roundFindUnique.mockResolvedValue(null);
    const res = await patch({ results: [{ pairingId: "g1", result: "WHITE_WIN" }] });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("roundNotFound");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("a reopen of a round that does not exist → 404, not 400 roundNotCompleted", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = await patch({ action: "reopen" });
    expect(res.status).toBe(404);
  });
});

describe("PATCH — results on a COMPLETED round are locked for every type", () => {
  it.each(ALL)("%s: results body on a COMPLETED round → 400 roundAlreadyCompleted", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    const body = (TEAM as readonly string[]).includes(type)
      ? { boardResults: [{ boardPairingId: "b1", result: "DRAW" }] }
      : { results: [{ pairingId: "g1", result: "DRAW" }] };
    const res = await patch(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("roundAlreadyCompleted");
    expect(transaction).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  it.each(TEAM)("%s: a lineup change on a COMPLETED round → 400 roundAlreadyCompleted", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "a", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("roundAlreadyCompleted");
    expect(editLineupTx).not.toHaveBeenCalled();
  });
});

describe("PATCH — reopen", () => {
  it.each(ALL)("%s: reopen a COMPLETED round → 200, ROUND_REOPENED audited COMPLETED → IN_PROGRESS", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    const res = await patch({ action: "reopen" });
    expect(res.status).toBe(200);
    expect(reopenRoundTx).toHaveBeenCalledWith(expect.anything(), "r3");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ROUND_REOPENED",
        before: { status: "COMPLETED" },
        after: { status: "IN_PROGRESS" },
        meta: { roundNumber: 3 },
      }),
      expect.anything(),
    );
    // The final round reopened un-finishes the tournament.
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
  });

  it.each(["PENDING", "PAIRED", "IN_PROGRESS"])(
    "reopen a %s round → 400 roundNotCompleted, nothing written",
    async (status) => {
      roundFindUnique.mockResolvedValue(round(status));
      const res = await patch({ action: "reopen" });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("roundNotCompleted");
      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it("an OPERATIONS collaborator may not reopen a completed round (config-level) → 403", async () => {
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      permission: "OPERATIONS",
      session: { user: { id: "u3" } },
    } as never);
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    const res = await patch({ action: "reopen" });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("requiresFullAccess");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("a FULL collaborator may reopen", async () => {
    vi.mocked(requireTournamentAccess).mockResolvedValue({
      permission: "FULL",
      session: { user: { id: "u3" } },
    } as never);
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    const res = await patch({ action: "reopen" });
    expect(res.status).toBe(200);
  });

  it("the round deleted while the reopen waited for its lock → 404 roundNotFound, no audit", async () => {
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    vi.mocked(reopenRoundTx).mockResolvedValue({ ok: false, code: "ROUND_GONE" } as never);
    const res = await patch({ action: "reopen" });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("roundNotFound");
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("a second reopen racing the first (already IN_PROGRESS under the lock) → 400 roundNotCompleted, no audit", async () => {
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    vi.mocked(reopenRoundTx).mockResolvedValue({ ok: false, code: "ROUND_NOT_COMPLETED" } as never);
    const res = await patch({ action: "reopen" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("roundNotCompleted");
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("an unknown action string is not a reopen: on a COMPLETED round the lock answers", async () => {
    roundFindUnique.mockResolvedValue(round("COMPLETED"));
    const res = await patch({ action: "REOPEN" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("roundAlreadyCompleted");
    expect(reopenRoundTx).not.toHaveBeenCalled();
  });
});

describe("PATCH — individual result entry (SWISS, ROUND_ROBIN, WAM, KNOCKOUT)", () => {
  it.each(INDIVIDUAL)("%s: a first result → 200, RESULT_ENTERED, no auto-backup", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    const res = await patch({ results: [{ pairingId: "g1", result: "WHITE_WIN" }] });
    expect(res.status).toBe(200);
    expect(createAutoBackup).not.toHaveBeenCalled();
    expect(enterIndividualResultsTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ results: [{ pairingId: "g1", result: "WHITE_WIN" }], overridesBefore: 0 }),
    );
    expect(enterTeamResultsTx).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ type: "RESULT_ENTERED" }), expect.anything());
  });

  it.each(INDIVIDUAL)("%s: changing an entered result is an override: auto-backup first, overridesBefore 1", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({
      ok: true, overrideCount: 1, changes: [{ id: "g2", from: "DRAW", to: "BLACK_WIN" }], completed: false,
    } as never);
    const res = await patch({ results: [{ pairingId: "g2", result: "BLACK_WIN" }] });
    expect(res.status).toBe(200);
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "RESULT_OVERRIDDEN", 3);
    expect(enterIndividualResultsTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ overridesBefore: 1 }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "RESULT_OVERRIDDEN",
        meta: expect.objectContaining({ changes: [{ pairingId: "g2", from: "DRAW", to: "BLACK_WIN" }] }),
      }),
      expect.anything(),
    );
  });

  it.each(INDIVIDUAL)("%s: a team-shaped body (boardResults) → 400 validationFailed", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    const res = await patch({ boardResults: [{ boardPairingId: "b1", result: "DRAW" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(INDIVIDUAL)("%s: a lineup body is not for individual tournaments → 400 validationFailed", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "a", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(400);
    expect(editLineupTx).not.toHaveBeenCalled();
  });

  it("a result on the bye of the round → 400 cannotUpdateByeResult", async () => {
    const res = await patch({ results: [{ pairingId: "bye", result: "WHITE_WIN" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("cannotUpdateByeResult");
  });

  it("a PENDING placeholder round has no games: any pairing id → 400 pairingNotInRound", async () => {
    roundFindUnique.mockResolvedValue({ ...round("PENDING"), pairings: [] });
    const res = await patch({ results: [{ pairingId: "g1", result: "DRAW" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("pairingNotInRound");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("the first offending entry decides: a valid game then a foreign one → pairingNotInRound, nothing written", async () => {
    const res = await patch({
      results: [
        { pairingId: "g1", result: "DRAW" },
        { pairingId: "other-round-game", result: "DRAW" },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("pairingNotInRound");
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["DOUBLE_FORFEIT"],
    ["DRAW_FORFEIT"],
    ["WHITE_WIN_FORFEIT"],
    ["BLACK_WIN_FORFEIT"],
    ["NOT_PLAYED"],
  ])("forfeit / clearing code %s is accepted by the schema", async (code) => {
    const res = await patch({ results: [{ pairingId: "g1", result: code }] });
    expect(res.status).toBe(200);
  });

  it("an entry that completes the round announces the next round", async () => {
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({ ok: true, overrideCount: 0, changes: [], completed: true } as never);
    await patch({ results: [{ pairingId: "g1", result: "WHITE_WIN" }] });
    expect(fireNextRoundPaired).toHaveBeenCalledWith("t1", 3);
    expect(syncTournamentStatus).toHaveBeenCalledWith("t1");
  });

  it("an entry that leaves the round open announces nothing", async () => {
    await patch({ results: [{ pairingId: "g1", result: "WHITE_WIN" }] });
    expect(fireNextRoundPaired).not.toHaveBeenCalled();
  });
});

describe("PATCH — refusals under the round lock", () => {
  it("round deleted while the entry waited → 404 roundNotFound, no audit, no announcement", async () => {
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({ ok: false, code: "ROUND_GONE" } as never);
    const res = await patch({ results: [{ pairingId: "g1", result: "DRAW" }] });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("roundNotFound");
    expect(logAudit).not.toHaveBeenCalled();
    expect(syncTournamentStatus).not.toHaveBeenCalled();
  });

  it("round completed by another writer meanwhile → 400 roundAlreadyCompleted", async () => {
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({ ok: false, code: "ROUND_COMPLETED" } as never);
    const res = await patch({ results: [{ pairingId: "g1", result: "DRAW" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("roundAlreadyCompleted");
  });

  it("a result entered on the game meanwhile (override seen only under the lock) → 409 resultAlreadyEntered", async () => {
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({ ok: false, code: "OVERRIDE_SEEN_UNDER_LOCK" } as never);
    const res = await patch({ results: [{ pairingId: "g1", result: "DRAW" }] });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("resultAlreadyEntered");
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("a validation refusal under the lock → 400 with the validator's key", async () => {
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({
      ok: false, code: "INVALID", error: { code: "pairingNotInRound", params: { pairingId: "g1" } },
    } as never);
    const res = await patch({ results: [{ pairingId: "g1", result: "DRAW" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("pairingNotInRound");
  });

  it("an explained block (knockout winner changed after a later round) → 409 { error, code, block }", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "KNOCKOUT", koGamesPerMatch: 1 });
    vi.mocked(enterIndividualResultsTx).mockResolvedValue({
      ok: false,
      code: "BLOCKED",
      block: { code: "KO_RESULT_LATER_ROUND", error: { ns: "tournamentApi", key: "koResultLaterRound" } },
    } as never);
    const res = await patch({ results: [{ pairingId: "g1", result: "BLACK_WIN" }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("KO_RESULT_LATER_ROUND");
    expect(res.body.block).toBeTruthy();
    expect(typeof res.body.error).toBe("string");
  });
});

describe("PATCH — team result entry and lineups (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM)", () => {
  it.each(TEAM)("%s: board results go to the team writer, never the individual one", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    const res = await patch({ boardResults: [{ boardPairingId: "b1", result: "DRAW" }] });
    expect(res.status).toBe(200);
    expect(enterTeamResultsTx).toHaveBeenCalled();
    expect(enterIndividualResultsTx).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ meta: expect.objectContaining({ teamPlay: true, boardCount: 1 }) }),
      expect.anything(),
    );
  });

  it.each(TEAM)("%s: an individual-shaped body (results) → 400 validationFailed", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    const res = await patch({ results: [{ pairingId: "g1", result: "DRAW" }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(TEAM)("%s: boardPlayerUpdates go to the lineup editor, no audit / backup", async (type) => {
    tournamentFindUnique.mockResolvedValue({ type, koGamesPerMatch: 1 });
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "a", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(200);
    expect(editLineupTx).toHaveBeenCalledWith(expect.anything(), {
      roundId: "r3",
      roundNumber: 3,
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "a", blackPlayerId: "b" }],
    });
    expect(enterTeamResultsTx).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  it("an empty lineup list → 400 validationFailed (at least one board)", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
    const res = await patch({ boardPlayerUpdates: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("validationFailed");
    expect(editLineupTx).not.toHaveBeenCalled();
  });

  it("a lineup board with an empty player id → 400 validationFailed", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "RR_TEAM", koGamesPerMatch: 1 });
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(400);
  });

  it("a lineup change on a board with a result → 409 LINEUP_AFTER_RESULT naming the way out", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
    vi.mocked(validateLineupUpdates).mockReturnValueOnce({ code: "cannotChangeLineupAfterResult" } as never);
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "a", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("LINEUP_AFTER_RESULT");
    expect(editLineupTx).not.toHaveBeenCalled();
  });

  it("a lineup with a player of neither team → 400 with the validator's key", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
    vi.mocked(validateLineupUpdates).mockReturnValueOnce({ code: "playerNotInTeam" } as never);
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "x", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("playerNotInTeam");
  });

  it("the round deleted while the lineup edit waited → 404", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
    vi.mocked(editLineupTx).mockResolvedValue({ ok: false, code: "ROUND_GONE" } as never);
    const res = await patch({
      boardPlayerUpdates: [{ boardPairingId: "b1", whitePlayerId: "a", blackPlayerId: "b" }],
    });
    expect(res.status).toBe(404);
  });

  it("a team board override snapshots the tournament before the write", async () => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
    const { db } = await import("@/lib/db");
    vi.mocked(db.boardPairing.findMany).mockResolvedValueOnce([{ id: "b1", result: "WHITE_WIN" }] as never);
    await patch({ boardResults: [{ boardPairingId: "b1", result: "BLACK_WIN" }] });
    expect(createAutoBackup).toHaveBeenCalledWith("t1", "RESULT_OVERRIDDEN", 3);
  });
});

describe("PATCH — malformed bodies never reach a writer", () => {
  it.each([
    ["{", "malformed JSON"],
    ["[]", "an array"],
    ['"results"', "a string"],
    ["true", "a boolean"],
    ['{"results":"WHITE_WIN"}', "results not an array"],
    ['{"results":[{"pairingId":"g1"}]}', "result missing"],
    ['{"results":[{"result":"DRAW"}]}', "pairing id missing"],
    ['{"results":[{"pairingId":"","result":"DRAW"}]}', "empty pairing id"],
  ])("individual: %s (%s) → 400", async (raw) => {
    const res = await patch(undefined, raw);
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["{", "malformed JSON"],
    ['{"boardResults":{}}', "boardResults not an array"],
    ['{"boardResults":[{"boardPairingId":"b1","result":"1-0"}]}', "a score string, not a result code"],
    ['{"boardPlayerUpdates":"b1"}', "a lineup that is not an array"],
  ])("team: %s (%s) → 400", async (raw) => {
    tournamentFindUnique.mockResolvedValue({ type: "SWISS_TEAM", koGamesPerMatch: 1 });
    const res = await patch(undefined, raw);
    expect(res.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  it("a round beyond the last one → 404 roundNotFound", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = (await DELETE(req("DELETE"), params("9"))) as unknown as Res;
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("roundNotFound");
    expect(transaction).not.toHaveBeenCalled();
  });
});
