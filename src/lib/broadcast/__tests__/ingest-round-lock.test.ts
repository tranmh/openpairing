/**
 * `ingestPgnText` — round lock order (src/lib/rounds/lock.ts).
 *
 * The ingest transaction writes BroadcastGame rows under rounds, may create
 * PENDING ResultSubmissions (result suggestions) and bumps the Tournament's
 * broadcast revision last. Every other writer of rows under a round takes the
 * Round row lock first, so the ingest does too: it locks every round it
 * touches (ascending roundNumber) as its first statement. That makes the
 * suggestion's duplicate re-check authoritative against a concurrent portal
 * or kiosk submission for the same game, and keeps Round → rows → Tournament
 * against the break-glass paths that hold the round and the tournament row
 * and then need the BroadcastGame rows.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const txCalls: string[] = [];
const rawCalls: Array<{ sql: string; values: unknown[] }> = [];
let duplicateUnderLock: { id: string } | null = null;

function rec(label: string, result: unknown = undefined) {
  return vi.fn(async () => {
    txCalls.push(label);
    return result;
  });
}

function makeTx() {
  return {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?").replace(/\s+/g, " ").trim();
      rawCalls.push({ sql, values });
      txCalls.push(`$queryRaw ${sql}`);
      return [];
    }),
    broadcastGame: {
      create: rec("broadcastGame.create", {}),
      update: rec("broadcastGame.update", {}),
      deleteMany: rec("broadcastGame.deleteMany", { count: 0 }),
    },
    pairing: {
      findUnique: rec("pairing.findUnique", { id: "p1", result: "NOT_PLAYED", whitePlayerId: "w1" }),
    },
    resultSubmission: {
      findFirst: vi.fn(async () => {
        txCalls.push("resultSubmission.findFirst");
        return duplicateUnderLock;
      }),
      create: rec("resultSubmission.create", {}),
    },
    broadcastSource: { update: rec("broadcastSource.update", {}) },
    tournament: { update: rec("tournament.update", {}) },
  };
}

let tx: ReturnType<typeof makeTx>;

vi.mock("@/lib/db", () => ({
  db: {
    broadcastSource: {
      findUniqueOrThrow: vi.fn(async () => ({
        id: "src-1",
        kind: "PGN_URL",
        roundId: null,
        boardMapping: null,
        suggestResults: true,
        tournament: { id: "t1", type: "SWISS", chess960: false, chess960Mode: null, chess960Sp: null },
      })),
      update: vi.fn(),
    },
    round: {
      findMany: vi.fn(async () => [
        { id: "round-1", roundNumber: 1, chess960Sp: null },
        { id: "round-2", roundNumber: 2, chess960Sp: null },
      ]),
    },
    pairing: {
      findFirst: vi.fn(async () => ({ round: { roundNumber: 2 } })),
      findMany: vi.fn(async (args: { where: { roundId: string } }) =>
        args.where.roundId === "round-2"
          ? [
              {
                id: "p1",
                boardNumber: 1,
                chess960Sp: null,
                whitePlayer: { name: "Alpha, Anna" },
                blackPlayer: { name: "Beta, Bert" },
              },
            ]
          : [],
      ),
    },
    teamPairing: { findMany: vi.fn(async () => []) },
    broadcastGame: {
      findMany: vi.fn(async (args: { where: { sourceId?: unknown } }) =>
        // This source's own rows: one finished game of round 1 (unchanged by
        // the batch) — its round must be locked too.
        args.where.sourceId === "src-1"
          ? [
              {
                id: "bg-old",
                roundId: "round-1",
                status: "UNMATCHED",
                pairingId: null,
                boardPairingId: null,
                venueBoard: null,
                pgn: '[White "X"]\n[Black "Y"]\n\n*',
                currentFen: "",
                moveCount: 0,
                resultTag: null,
                whiteClockSec: null,
                blackClockSec: null,
                lastError: null,
              },
            ]
          : [],
      ),
    },
    $transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  },
}));

import { ingestPgnText } from "../ingest";

const PGN = `[Event "Club"]
[Round "2"]
[White "Alpha, Anna"]
[Black "Beta, Bert"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 1-0
`;

beforeEach(() => {
  txCalls.length = 0;
  rawCalls.length = 0;
  duplicateUnderLock = null;
  tx = makeTx();
});

describe("ingestPgnText — round lock first (G1/G3)", () => {
  it("locks every touched round, ascending, as the first statement of the transaction", async () => {
    await ingestPgnText("src-1", PGN);

    expect(txCalls[0]).toBe(
      '$queryRaw SELECT "id" FROM "Round" WHERE "id" = ANY(?) ORDER BY "roundNumber", "id" FOR NO KEY UPDATE',
    );
    expect([...(rawCalls[0].values[0] as string[])].sort()).toEqual(["round-1", "round-2"]);
    expect(rawCalls).toHaveLength(1);
    // The Tournament row stays last.
    expect(txCalls.at(-1)).toBe("tournament.update");
  });

  it("creates a suggestion when the re-check under the lock finds no open submission", async () => {
    const summary = await ingestPgnText("src-1", PGN);

    expect(summary.suggestedResults).toBe(1);
    const lock = txCalls.findIndex((c) => c.startsWith("$queryRaw"));
    const recheck = txCalls.indexOf("resultSubmission.findFirst");
    const create = txCalls.indexOf("resultSubmission.create");
    expect(lock).toBe(0);
    expect(recheck).toBeGreaterThan(lock);
    expect(create).toBeGreaterThan(recheck);
  });

  it("an open submission seen under the lock (portal / kiosk got there first) creates nothing", async () => {
    duplicateUnderLock = { id: "sub-portal" };

    const summary = await ingestPgnText("src-1", PGN);

    expect(summary.suggestedResults).toBe(0);
    expect(txCalls).not.toContain("resultSubmission.create");
    expect(txCalls[0]).toMatch(/^\$queryRaw .* FOR NO KEY UPDATE$/);
  });
});
