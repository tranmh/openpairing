/**
 * DIRECT_SUBMIT result transaction safety, on the statements the route issues
 * (recorded by tx-recorder): the round lock, the conditional result write, the
 * APPROVED submission, the round-status update (updateRoundStatus gets the
 * transaction client) and the audit entry all run inside one transaction,
 * on the transaction client. No write goes through the bare `db` client.
 *
 * The pins cover the transaction (begin → commit / rollback) and the absence
 * of writes outside it, not the reads before it: an added or merged read in
 * front of the transaction is no safety change.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/audit", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    logAudit: vi.fn(async (args: unknown, client?: unknown) => recorder.recordAudit(args, client)),
    portalActor: vi.fn((email: string) => ({ kind: "PORTAL", email })),
  };
});
vi.mock("@/lib/public/resolve-public-tournament", () => ({
  resolvePublicTournamentForApi: vi.fn(async () => ({
    id: "t1",
    name: "Cup",
    publicSlug: "cup",
    resultEntryMode: "DIRECT_SUBMIT",
  })),
}));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: vi.fn(async () => "white@x") }));

import {
  recorder,
  transactionStatements,
  writesOutsideTransaction,
} from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { POST } from "../route";

/** The statements of the transaction, begin through commit / rollback. */
const transaction = () => transactionStatements(recorder.log);

beforeEach(() => {
  recorder.reset();
  recorder
    .on("db.player.findUnique", () => ({ id: "pw", tournamentId: "t1", email: "white@x", name: "W" }))
    .on("db.pairing.findUnique", () => ({
      id: "pg1",
      roundId: "r1",
      whitePlayerId: "pw",
      blackPlayerId: "pb",
      result: "NOT_PLAYED",
      round: { id: "r1", tournamentId: "t1", status: "IN_PROGRESS", roundNumber: 2 },
      whitePlayer: { id: "pw", email: "white@x", name: "W" },
      blackPlayer: { id: "pb", email: "black@x", name: "B" },
    }))
    .on("db.resultSubmission.findFirst", () => null)
    .on("tx.$queryRaw", () => [{ status: "IN_PROGRESS" }])
    .on("tx.pairing.updateMany", () => ({ count: 1 }))
    .on("tx.resultSubmission.create", () => ({ id: "sub1" }))
    .on("tx.pairing.findMany", () => [{ result: "WHITE_WIN" }, { result: "DRAW" }]);
});

const post = () =>
  POST(
    new Request("http://x/api/public/tournaments/cup/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairingId: "pg1", claimedResult: "WHITE_WIN", playerId: "pw" }),
    }),
    { params: Promise.resolve({ slugOrId: "cup" }) },
  );

describe("DIRECT_SUBMIT result transaction safety", () => {
  it("runs every write inside one transaction on the transaction client", async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(transaction()).toEqual([
      "db.$transaction:begin",
      "tx.$queryRaw",
      "tx.pairing.updateMany",
      "tx.resultSubmission.create",
      // updateRoundStatus reads and writes on the transaction client.
      "tx.pairing.findMany",
      "tx.round.update",
      "logAudit",
      "db.$transaction:commit",
    ]);
    expect(writesOutsideTransaction(recorder.log)).toEqual([]);
    expect(recorder.log).toContain("logAudit RESULT_ENTERED (tx)");
    expect(recorder.log).toContain(
      'tx.round.update {"data":{"status":"COMPLETED"},"where":{"id":"r1"}}',
    );
  });

  it("rolls the whole write back when the conditional result write loses the race", async () => {
    recorder.on("tx.pairing.updateMany", () => ({ count: 0 }));
    const res = await post();
    expect(res.status).toBe(409);
    expect(transaction()).toEqual([
      "db.$transaction:begin",
      "tx.$queryRaw",
      "tx.pairing.updateMany",
      "db.$transaction:rollback",
    ]);
    expect(writesOutsideTransaction(recorder.log)).toEqual([]);
  });
});
