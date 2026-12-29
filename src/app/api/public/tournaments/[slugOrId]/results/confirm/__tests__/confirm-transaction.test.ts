/**
 * Result confirmation transaction safety, on the statements the route issues
 * (recorded by tx-recorder): confirming the submission, writing the result,
 * the round status and the highlight reads all run inside one transaction on
 * the transaction client; no write goes through the bare `db` client, and a
 * lost race rolls everything back.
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
    resultEntryMode: "BOTH_CONFIRM",
  })),
}));
vi.mock("@/lib/portal-auth", () => ({ getPortalEmail: vi.fn(async () => "black@x") }));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: (...a: unknown[]) => unknown) => fn,
}));

import {
  recorder,
  transactionStatements,
  writesOutsideTransaction,
} from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";
import { POST } from "../route";

/** The statements of the transaction, begin through commit / rollback. */
const transaction = () => transactionStatements(recorder.log);

/** The transaction opens with the round lock. */
const TX_START = ["db.$transaction:begin", "tx.$queryRaw"];

beforeEach(() => {
  recorder.reset();
  recorder
    .on("db.resultSubmission.findUnique", () => ({
      id: "sub1",
      status: "PENDING",
      claimedResult: "DRAW",
      submittedByEmail: "white@x",
      pairingId: "pg1",
      pairing: {
        id: "pg1",
        roundId: "r1",
        result: "NOT_PLAYED",
        whitePlayerId: "pw",
        blackPlayerId: "pb",
        whitePlayer: { id: "pw", email: "white@x" },
        blackPlayer: { id: "pb", email: "black@x" },
        round: { id: "r1", tournamentId: "t1", status: "IN_PROGRESS" },
      },
    }))
    .on("tx.$queryRaw", () => [{ status: "IN_PROGRESS" }])
    .on("tx.resultSubmission.updateMany", () => ({ count: 1 }))
    .on("tx.pairing.updateMany", () => ({ count: 1 }))
    .on("tx.pairing.findMany", () => [{ result: "DRAW" }, { result: "NOT_PLAYED" }]);
});

const post = () =>
  POST(
    new Request("http://x/api/public/tournaments/cup/results/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resultSubmissionId: "sub1" }),
    }),
    { params: Promise.resolve({ slugOrId: "cup" }) },
  );

describe("Result confirmation transaction safety", () => {
  it("confirms and writes the result inside one transaction on the transaction client", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(transaction()).toEqual([
      ...TX_START,
      "tx.resultSubmission.updateMany",
      "tx.pairing.updateMany",
      "logAudit",
      "tx.pairing.findMany",
      "tx.round.update",
      "db.$transaction:commit",
    ]);
    expect(writesOutsideTransaction(recorder.log)).toEqual([]);
    expect(recorder.log).toContain("logAudit RESULT_SUBMISSION_DECIDED (tx)");
    expect(recorder.log).toContain(
      'tx.round.update {"data":{"status":"IN_PROGRESS"},"where":{"id":"r1"}}',
    );
  });

  it("completes the round on the transaction client when every game has a result", async () => {
    recorder.on("tx.pairing.findMany", () => [{ result: "DRAW" }, { result: "WHITE_WIN" }]);
    const res = await post();
    expect(res.status).toBe(200);
    expect(recorder.log).toContain(
      'tx.round.update {"data":{"status":"COMPLETED"},"where":{"id":"r1"}}',
    );
    expect(transaction().at(-1)).toBe("db.$transaction:commit");
    expect(writesOutsideTransaction(recorder.log)).toEqual([]);
  });

  it("a decisive result reads the highlight inputs on the transaction client too", async () => {
    recorder.on("db.resultSubmission.findUnique", () => ({
      id: "sub1",
      status: "PENDING",
      claimedResult: "WHITE_WIN",
      submittedByEmail: "white@x",
      pairingId: "pg1",
      pairing: {
        id: "pg1",
        roundId: "r1",
        result: "NOT_PLAYED",
        whitePlayerId: "pw",
        blackPlayerId: "pb",
        whitePlayer: { id: "pw", email: "white@x" },
        blackPlayer: { id: "pb", email: "black@x" },
        round: { id: "r1", tournamentId: "t1", status: "IN_PROGRESS" },
      },
    }));
    const res = await post();
    expect(res.status).toBe(200);
    const inTx = transaction();
    expect(inTx.at(-1)).toBe("db.$transaction:commit");
    const highlightReads = ["player.findUnique", "round.findUnique", "boardPairing.findMany"];
    expect(inTx).toEqual(expect.arrayContaining(highlightReads.map((read) => `tx.${read}`)));
    const statements = recorder.log.map((line) => line.split(" ")[0]);
    for (const read of highlightReads) expect(statements).not.toContain(`db.${read}`);
    expect(writesOutsideTransaction(recorder.log)).toEqual([]);
  });

  it.each([
    ["the submission was decided meanwhile", "tx.resultSubmission.updateMany", ["tx.resultSubmission.updateMany"]],
    [
      "a result was entered meanwhile",
      "tx.pairing.updateMany",
      ["tx.resultSubmission.updateMany", "tx.pairing.updateMany"],
    ],
  ])("rolls everything back with 409 when %s", async (_label, key, ran) => {
    recorder.on(key, () => ({ count: 0 }));
    const res = await post();
    expect(res.status).toBe(409);
    expect(transaction()).toEqual([...TX_START, ...ran, "db.$transaction:rollback"]);
    expect(writesOutsideTransaction(recorder.log)).toEqual([]);
  });
});
