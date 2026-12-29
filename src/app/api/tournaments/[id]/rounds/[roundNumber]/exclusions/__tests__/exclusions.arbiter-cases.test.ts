/**
 * Announced byes (exclusions) of a round, from the arbiter's side (A24): the
 * player who said "I can't play round 4" is excluded before round 4 is
 * paired. Corner cases: the same player sent twice (a double click, an MCP
 * client), the round already paired / under way / finished, every tournament
 * type, a round-robin in manual mode.
 *
 * `excludedRound` carries `@@unique([playerId, roundId])`: the fake
 * `createMany` below enforces it like Postgres does.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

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
  requireTournamentReadAccess: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
const previewActiveStage = vi.fn();
vi.mock("@/lib/stages/ensure-stage", () => ({
  previewActiveStage: (...a: unknown[]) => previewActiveStage(...a),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));

const roundFindUnique = vi.fn();
const playerFindMany = vi.fn();
const tournamentFindUnique = vi.fn();
const stageFindUnique = vi.fn();
const txDeleteMany = vi.fn();
const txCreateMany = vi.fn();
const txFindMany = vi.fn();
const txUpdateMany = vi.fn();
type Row = { id: string; playerId: string; status: string; requestedBy: string; note?: string };
/** The round's ExcludedRound rows as the transaction sees them. */
let rows: Row[] = [];
let lockedStatus: string | null = "PENDING";

vi.mock("@/lib/db", () => ({
  db: {
    round: { findUnique: (...a: unknown[]) => roundFindUnique(...a) },
    excludedRound: { findMany: vi.fn(async () => []) },
    player: { findMany: (...a: unknown[]) => playerFindMany(...a) },
    tournament: { findUnique: (...a: unknown[]) => tournamentFindUnique(...a) },
    stage: { findUnique: (...a: unknown[]) => stageFindUnique(...a) },
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: async () => (lockedStatus === null ? [] : [{ status: lockedStatus }]),
        excludedRound: {
          findMany: async (args: { where: { roundId: string; requestedBy: string } }) => {
            txFindMany(args);
            return rows.filter((r) => r.requestedBy === args.where.requestedBy).map((r) => ({ ...r }));
          },
          updateMany: async (args: { where: { id: { in: string[] } }; data: { status: string } }) => {
            txUpdateMany(args);
            for (const r of rows) if (args.where.id.in.includes(r.id)) r.status = args.data.status;
            return { count: args.where.id.in.length };
          },
          deleteMany: txDeleteMany,
          createMany: txCreateMany,
        },
      }),
  },
}));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { notifyAdmin } from "@/lib/notify/notify-admin";
import { PUT } from "../route";

type Res = { body: { error?: string; code?: string; playerIds?: string[] }; status: number };

const PLAYERS = ["p1", "p2", "p3", "p-ü"];

beforeEach(() => {
  vi.clearAllMocks();
  lockedStatus = "PENDING";
  rows = [];
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  roundFindUnique.mockResolvedValue({ id: "r4", roundNumber: 4, status: "PENDING", pairingSystem: null, stageId: null });
  tournamentFindUnique.mockResolvedValue({ id: "t1", type: "SWISS", status: "IN_PROGRESS", rounds: 7, rrMode: "standard" });
  stageFindUnique.mockResolvedValue(null);
  previewActiveStage.mockResolvedValue({ stage: { pairingSystem: "SWISS" } });
  // Prisma's `id IN (…)` answers every matching row once.
  playerFindMany.mockImplementation(async (args: { where: { id: { in: string[] } } }) =>
    [...new Set(args.where.id.in)].filter((id) => PLAYERS.includes(id)).map((id) => ({ id })),
  );
  txCreateMany.mockImplementation(async ({ data }: { data: { playerId: string; roundId: string }[] }) => {
    const seen = new Set<string>();
    for (const row of data) {
      const key = `${row.playerId}|${row.roundId}`;
      if (seen.has(key)) {
        throw Object.assign(new Error("Unique constraint failed on the fields: (`playerId`,`roundId`)"), {
          code: "P2002",
          name: "PrismaClientKnownRequestError",
        });
      }
      seen.add(key);
    }
    return { count: data.length };
  });
});

function put(body: unknown, roundNumber = "4") {
  return PUT(
    new Request(`http://x/api/tournaments/t1/rounds/${roundNumber}/exclusions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "t1", roundNumber }) },
  ) as unknown as Promise<Res>;
}

describe("the same player twice in one request", () => {
  it("[p1, p1] → 200, p1 excluded once (never a unique-violation 500)", async () => {
    const res = await put({ playerIds: ["p1", "p1"] });
    expect(res.status).toBe(200);
    expect(txCreateMany).toHaveBeenCalledWith({ data: [{ playerId: "p1", roundId: "r4" }] });
    expect(res.body.playerIds).toEqual(["p1"]);
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("[p2, p1, p2, p3, p1] keeps the first-seen order: p2, p1, p3", async () => {
    const res = await put({ playerIds: ["p2", "p1", "p2", "p3", "p1"] });
    expect(res.status).toBe(200);
    expect(res.body.playerIds).toEqual(["p2", "p1", "p3"]);
    expect(txCreateMany.mock.calls[0][0].data.map((r: { playerId: string }) => r.playerId)).toEqual(["p2", "p1", "p3"]);
  });

  it("a duplicate of a foreign id is still refused 400 playerNotInTournament", async () => {
    const res = await put({ playerIds: ["x9", "x9"] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("playerNotInTournament");
    expect(txDeleteMany).not.toHaveBeenCalled();
  });
});

describe("which rounds take exclusions", () => {
  it.each([
    ["PENDING", 200],
    ["PAIRED", 200],
  ])("a %s round → %i (not started: the next (re)generation reads them)", async (status, code) => {
    lockedStatus = status;
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(code);
  });

  it.each(["IN_PROGRESS", "COMPLETED"])("a %s round → 409 EXCLUSIONS_ROUND_STARTED, nothing written", async (status) => {
    lockedStatus = status;
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EXCLUSIONS_ROUND_STARTED");
    expect(txDeleteMany).not.toHaveBeenCalled();
    expect(txCreateMany).not.toHaveBeenCalled();
  });

  it("clearing the exclusions of a started round is refused too (its pairing is fixed)", async () => {
    lockedStatus = "IN_PROGRESS";
    const res = await put({ playerIds: [] });
    expect(res.status).toBe(409);
    expect(txDeleteMany).not.toHaveBeenCalled();
  });

  it("a round beyond the last one → 404 roundNotFound", async () => {
    roundFindUnique.mockResolvedValue(null);
    const res = await put({ playerIds: ["p1"] }, "99");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("roundNotFound");
  });

  it("the tournament deleted between the round read and the type read → 404, nothing written", async () => {
    tournamentFindUnique.mockResolvedValue(null);
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(404);
    expect(txDeleteMany).not.toHaveBeenCalled();
  });
});

describe("every tournament type", () => {
  it.each([
    ["SWISS", "standard", 200],
    ["ROUND_ROBIN", "standard", 409],
    ["ROUND_ROBIN", "manual", 200],
    ["WAM", "standard", 409],
    ["KNOCKOUT", "standard", 409],
    ["SWISS_TEAM", "standard", 409],
    ["RR_TEAM", "standard", 409],
    ["KNOCKOUT_TEAM", "standard", 409],
  ])("%s (rrMode %s) → %i", async (type, rrMode, code) => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type, status: "IN_PROGRESS", rounds: 7, rrMode });
    previewActiveStage.mockResolvedValue({ stage: { pairingSystem: type } });
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(code);
    if (code === 409) expect(res.body.code).toBe("EXCLUSIONS_NOT_SWISS");
  });

  it("the round's recorded system wins over the type: a Swiss round of a KO-typed tournament takes them", async () => {
    tournamentFindUnique.mockResolvedValue({ id: "t1", type: "KNOCKOUT", status: "IN_PROGRESS", rounds: 7, rrMode: null });
    roundFindUnique.mockResolvedValue({ id: "r4", roundNumber: 4, status: "PENDING", pairingSystem: "SWISS", stageId: null });
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(200);
  });

  it("the knockout stage of a Swiss pipeline refuses them (the stage's system decides)", async () => {
    roundFindUnique.mockResolvedValue({ id: "r4", roundNumber: 4, status: "PENDING", pairingSystem: null, stageId: "s2" });
    stageFindUnique.mockResolvedValue({ pairingSystem: "KNOCKOUT" });
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EXCLUSIONS_NOT_SWISS");
  });
});

describe("bodies", () => {
  it.each<[unknown, string]>([
    [{ playerIds: [""] }, "an empty id"],
    [{ playerIds: "p1" }, "a string, not a list"],
    [{ playerIds: [1] }, "a number id"],
    [{}, "the list missing"],
    [null, "null"],
  ])("%j (%s) → 400, nothing written", async (body) => {
    const res = await put(body);
    expect(res.status).toBe(400);
    expect(txDeleteMany).not.toHaveBeenCalled();
  });

  it("every player of the round excluded at once is accepted (the engine then pairs nobody)", async () => {
    const res = await put({ playerIds: PLAYERS });
    expect(res.status).toBe(200);
    expect(res.body.playerIds).toEqual(PLAYERS);
  });
});

// Decision D7-3: the arbiter's save replaces the arbiter's rows; a player's own
// bye request is never deleted (its note and time survive). Listed = approved;
// an approved request not listed = rejected (the player sees it); a pending or
// rejected request not listed = left as it is.
describe("players' own bye requests survive the arbiter's save", () => {
  const playerRow = (playerId: string, status: string): Row => ({
    id: `x-${playerId}`,
    playerId,
    status,
    requestedBy: "PLAYER",
    note: "family wedding",
  });
  const statusOf = (playerId: string) => rows.find((r) => r.playerId === playerId)?.status;

  it("a pending request the arbiter did not list stays PENDING (not deleted)", async () => {
    rows = [playerRow("p2", "PENDING")];
    const res = await put({ playerIds: ["p1"] });
    expect(res.status).toBe(200);
    expect(statusOf("p2")).toBe("PENDING");
    expect(rows[0].note).toBe("family wedding");
    expect(txDeleteMany).toHaveBeenCalledWith({ where: { roundId: "r4", requestedBy: { not: "PLAYER" } } });
    expect(txCreateMany).toHaveBeenCalledWith({ data: [{ playerId: "p1", roundId: "r4" }] });
  });

  it("an empty save keeps a pending request and only clears the arbiter's rows", async () => {
    rows = [playerRow("p2", "PENDING")];
    const res = await put({ playerIds: [] });
    expect(res.status).toBe(200);
    expect(statusOf("p2")).toBe("PENDING");
    expect(txUpdateMany).not.toHaveBeenCalled();
    expect(txCreateMany).not.toHaveBeenCalled();
  });

  it.each(["PENDING", "REJECTED"])("a %s request the arbiter lists is approved in place (no second row)", async (status) => {
    rows = [playerRow("p2", status)];
    const res = await put({ playerIds: ["p2"] });
    expect(res.status).toBe(200);
    expect(statusOf("p2")).toBe("APPROVED");
    expect(rows[0].requestedBy).toBe("PLAYER");
    expect(rows[0].note).toBe("family wedding");
    expect(txCreateMany).not.toHaveBeenCalled();
    expect(res.body.playerIds).toEqual(["p2"]);
  });

  it.each(["APPROVED", "AUTO"])("an %s request the arbiter keeps listed is left untouched", async (status) => {
    rows = [playerRow("p2", status)];
    await put({ playerIds: ["p2", "p3"] });
    expect(statusOf("p2")).toBe(status);
    expect(txUpdateMany).not.toHaveBeenCalled();
    expect(txCreateMany).toHaveBeenCalledWith({ data: [{ playerId: "p3", roundId: "r4" }] });
  });

  it.each(["APPROVED", "AUTO"])("an %s request the arbiter takes off the list is REJECTED, not deleted", async (status) => {
    rows = [playerRow("p2", status)];
    await put({ playerIds: [] });
    expect(statusOf("p2")).toBe("REJECTED");
    expect(rows).toHaveLength(1);
  });

  it("a rejected request not listed stays REJECTED", async () => {
    rows = [playerRow("p2", "REJECTED")];
    await put({ playerIds: ["p1"] });
    expect(statusOf("p2")).toBe("REJECTED");
    expect(txUpdateMany).not.toHaveBeenCalled();
  });

  it("mixed: approve one, reject one, keep one pending, add an arbiter exclusion", async () => {
    rows = [playerRow("p1", "PENDING"), playerRow("p2", "APPROVED"), playerRow("p3", "PENDING")];
    const res = await put({ playerIds: ["p1", "p-ü"] });
    expect(res.status).toBe(200);
    expect(rows.map((r) => [r.playerId, r.status])).toEqual([
      ["p1", "APPROVED"],
      ["p2", "REJECTED"],
      ["p3", "PENDING"],
    ]);
    expect(txCreateMany).toHaveBeenCalledWith({ data: [{ playerId: "p-ü", roundId: "r4" }] });
  });

  // The dialog shows a pending request ticked and sends the pending ids it
  // showed (`pendingPlayerIds`): one the arbiter unticked is rejected, one
  // that came in while the dialog was open (not shown) stays pending.
  it("a pending request the dialog showed and the arbiter unticked is REJECTED; one not shown stays PENDING", async () => {
    rows = [playerRow("p1", "PENDING"), playerRow("p2", "PENDING"), playerRow("p3", "PENDING")];
    const res = await put({ playerIds: ["p1"], pendingPlayerIds: ["p1", "p2"] });
    expect(res.status).toBe(200);
    expect(rows.map((r) => [r.playerId, r.status])).toEqual([
      ["p1", "APPROVED"],
      ["p2", "REJECTED"],
      ["p3", "PENDING"],
    ]);
    expect(rows).toHaveLength(3);
  });

  it("a started round refuses before any request is touched", async () => {
    lockedStatus = "IN_PROGRESS";
    rows = [playerRow("p2", "PENDING")];
    const res = await put({ playerIds: ["p2"] });
    expect(res.status).toBe(409);
    expect(statusOf("p2")).toBe("PENDING");
    expect(txFindMany).not.toHaveBeenCalled();
  });
});
