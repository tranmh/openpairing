/**
 * Characterization of DELETE /api/tournaments/[id]/rounds/[roundNumber]
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D0) before its
 * policy and transaction move to src/lib/rounds/delete-round.ts.
 *
 * delete-round.test.ts pins single cases of each branch; fide-mode-round-player-locks
 * pins the FIDE lock for SWISS. This file pins the parts a policy table must
 * reproduce exactly: the full guard matrix (every TournamentType, every rrMode,
 * PAIRED / IN_PROGRESS / COMPLETED, latest / non-latest) including WHICH error
 * wins when several apply, the FIDE break-glass revoke placement for every
 * type, and the statement order of every transaction branch.
 *
 * `revokeFideMode` is replaced by a recorder (it stamps `new Date()`); the
 * real `assertFideModeAllows` runs.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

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
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/lib/db", async () =>
  (await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder")).recordingDbModule(),
);
vi.mock("@/lib/backup", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    createAutoBackup: vi.fn(async (...a: unknown[]) => recorder.record("createAutoBackup", a)),
  };
});
vi.mock("@/lib/audit", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    logAudit: vi.fn(async (args: unknown, tx?: unknown) => recorder.recordAudit(args, tx)),
    userActor: vi.fn(() => ({ kind: "USER", id: "u1" })),
  };
});
vi.mock("@/lib/tournament-status", async () => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    syncTournamentStatus: vi.fn(async (...a: unknown[]) => {
      recorder.record("syncTournamentStatus", a);
      return null;
    }),
  };
});
vi.mock("@/lib/fide-mode", async (importOriginal) => {
  const { recorder } = await import("@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder");
  return {
    ...(await importOriginal<typeof import("@/lib/fide-mode")>()),
    revokeFideMode: vi.fn(async (tx: unknown, ...rest: unknown[]) =>
      recorder.record("revokeFideMode", [recorder.isTx(tx) ? "tx" : "no tx", ...rest]),
    ),
  };
});

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

interface Scenario {
  type: string | null;
  rrMode?: string | null;
  fideMode?: string;
  status?: string;
  roundNumber?: number;
  /** Highest non-PENDING round number; null = there is none. */
  latest?: number | null;
  /** db.pairing.count result (recorded, non-bye results in the round). */
  recorded?: number;
  /** tx.round.count result after the delete. */
  remaining?: number;
}

function setup(s: Scenario) {
  const roundNumber = s.roundNumber ?? 3;
  recorder.reset();
  recorder.on("db.round.findUnique", () => ({
    id: `round-${roundNumber}`,
    roundNumber,
    status: s.status ?? "PAIRED",
  }));
  recorder.on("db.tournament.findUnique", () =>
    s.type === null
      ? null
      : { type: s.type, rrMode: s.rrMode ?? "standard", fideMode: s.fideMode ?? "NONE" },
  );
  // The latest-round read and the recorded-results count answer the same on
  // `db` (pre-check) and on the transaction (re-check under the round lock):
  // nothing changes between the two in these scenarios.
  recorder.on("round.findFirst", () => {
    const latest = s.latest === undefined ? roundNumber : s.latest;
    return latest === null ? null : { id: `round-${latest}`, roundNumber: latest };
  });
  recorder.on("pairing.count", () => s.recorded ?? 0);
  recorder.on("tx.round.count", () => s.remaining ?? 2);
  // The round lock: lockRoundForDelete (single scope) returns the status;
  // lockTournamentRounds (package scope) the rounds it locked, the addressed
  // one among them, whose status is then read.
  recorder.on("tx.$queryRaw", (sql: unknown) =>
    String(sql).includes('WHERE "id" = ?') ? [{ status: s.status ?? "PAIRED" }] : [{ id: `round-${roundNumber}` }],
  );
  recorder.on("tx.round.findUnique", () => ({ status: s.status ?? "PAIRED" }));
}

type Res = { body: Record<string, unknown>; status: number };

async function del(s: Scenario, body?: unknown): Promise<Res & { jsonCalls: number }> {
  setup(s);
  const json = vi.fn(() =>
    body === undefined ? Promise.reject(new SyntaxError("Unexpected end of JSON input")) : Promise.resolve(body),
  );
  const roundNumber = String(s.roundNumber ?? 3);
  const { DELETE } = await import("../route");
  const res = (await DELETE({ json } as unknown as Request, {
    params: Promise.resolve({ id: "t1", roundNumber }),
  })) as unknown as Res;
  return { ...res, jsonCalls: json.mock.calls.length };
}

/** "200 single" / "200 package" / "<status> <error>" — the outcome of one DELETE. */
function outcome(res: Res): string {
  if (res.status !== 200) return `${res.status} ${String(res.body.error)}`;
  if (recorder.log.some((l) => l.startsWith("tx.round.deleteMany"))) return "200 package";
  if (recorder.log.some((l) => l.startsWith("tx.round.delete "))) return "200 single";
  return "200 ?";
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
});

/** Every TournamentType, and every rrMode value where the handler reads it. */
const CONFIGS: { label: string; type: string | null; rrMode?: string }[] = [
  { label: "SWISS", type: "SWISS" },
  { label: "KNOCKOUT", type: "KNOCKOUT" },
  { label: "KNOCKOUT_TEAM", type: "KNOCKOUT_TEAM" },
  { label: "SWISS_TEAM", type: "SWISS_TEAM" },
  { label: "ROUND_ROBIN/standard", type: "ROUND_ROBIN", rrMode: "standard" },
  { label: "ROUND_ROBIN/scheveningen", type: "ROUND_ROBIN", rrMode: "scheveningen" },
  { label: "ROUND_ROBIN/simultaneous", type: "ROUND_ROBIN", rrMode: "simultaneous" },
  { label: "ROUND_ROBIN/manual", type: "ROUND_ROBIN", rrMode: "manual" },
  { label: "RR_TEAM/standard", type: "RR_TEAM", rrMode: "standard" },
  { label: "RR_TEAM/manual", type: "RR_TEAM", rrMode: "manual" },
  { label: "WAM/standard", type: "WAM", rrMode: "standard" },
  { label: "WAM/manual", type: "WAM", rrMode: "manual" },
  { label: "(tournament row missing)", type: null },
];

describe("DELETE round — guard matrix (which error wins)", () => {
  test("every type × rrMode × PAIRED/COMPLETED × latest/non-latest", async () => {
    const matrix: Record<string, string> = {};
    for (const c of CONFIGS) {
      for (const status of ["PAIRED", "COMPLETED"]) {
        for (const latest of [true, false]) {
          const res = await del({
            type: c.type,
            rrMode: c.rrMode,
            status,
            roundNumber: 2,
            latest: latest ? 2 : 3,
          });
          matrix[`${c.label} ${status} ${latest ? "latest" : "non-latest"}`] = outcome(res);
        }
      }
    }
    expect(matrix).toMatchInlineSnapshot(`
      {
        "(tournament row missing) COMPLETED latest": "400 cannotDeleteCompletedRound",
        "(tournament row missing) COMPLETED non-latest": "400 cannotDeleteCompletedRound",
        "(tournament row missing) PAIRED latest": "200 single",
        "(tournament row missing) PAIRED non-latest": "400 canOnlyDeleteLatestRound",
        "KNOCKOUT COMPLETED latest": "400 cannotDeleteCompletedRound",
        "KNOCKOUT COMPLETED non-latest": "400 cannotDeleteCompletedRound",
        "KNOCKOUT PAIRED latest": "200 single",
        "KNOCKOUT PAIRED non-latest": "400 canOnlyDeleteLatestRound",
        "KNOCKOUT_TEAM COMPLETED latest": "400 cannotDeleteCompletedRound",
        "KNOCKOUT_TEAM COMPLETED non-latest": "400 cannotDeleteCompletedRound",
        "KNOCKOUT_TEAM PAIRED latest": "200 single",
        "KNOCKOUT_TEAM PAIRED non-latest": "400 canOnlyDeleteLatestRound",
        "ROUND_ROBIN/manual COMPLETED latest": "200 single",
        "ROUND_ROBIN/manual COMPLETED non-latest": "200 single",
        "ROUND_ROBIN/manual PAIRED latest": "200 single",
        "ROUND_ROBIN/manual PAIRED non-latest": "200 single",
        "ROUND_ROBIN/scheveningen COMPLETED latest": "200 package",
        "ROUND_ROBIN/scheveningen COMPLETED non-latest": "200 package",
        "ROUND_ROBIN/scheveningen PAIRED latest": "200 package",
        "ROUND_ROBIN/scheveningen PAIRED non-latest": "200 package",
        "ROUND_ROBIN/simultaneous COMPLETED latest": "200 package",
        "ROUND_ROBIN/simultaneous COMPLETED non-latest": "200 package",
        "ROUND_ROBIN/simultaneous PAIRED latest": "200 package",
        "ROUND_ROBIN/simultaneous PAIRED non-latest": "200 package",
        "ROUND_ROBIN/standard COMPLETED latest": "200 package",
        "ROUND_ROBIN/standard COMPLETED non-latest": "200 package",
        "ROUND_ROBIN/standard PAIRED latest": "200 package",
        "ROUND_ROBIN/standard PAIRED non-latest": "200 package",
        "RR_TEAM/manual COMPLETED latest": "200 single",
        "RR_TEAM/manual COMPLETED non-latest": "200 single",
        "RR_TEAM/manual PAIRED latest": "200 single",
        "RR_TEAM/manual PAIRED non-latest": "200 single",
        "RR_TEAM/standard COMPLETED latest": "200 package",
        "RR_TEAM/standard COMPLETED non-latest": "200 package",
        "RR_TEAM/standard PAIRED latest": "200 package",
        "RR_TEAM/standard PAIRED non-latest": "200 package",
        "SWISS COMPLETED latest": "400 cannotDeleteCompletedRound",
        "SWISS COMPLETED non-latest": "400 cannotDeleteCompletedRound",
        "SWISS PAIRED latest": "200 single",
        "SWISS PAIRED non-latest": "400 canOnlyDeleteLatestRound",
        "SWISS_TEAM COMPLETED latest": "400 cannotDeleteCompletedRound",
        "SWISS_TEAM COMPLETED non-latest": "400 canOnlyDeleteLatestRound",
        "SWISS_TEAM PAIRED latest": "200 single",
        "SWISS_TEAM PAIRED non-latest": "400 canOnlyDeleteLatestRound",
        "WAM/manual COMPLETED latest": "200 package",
        "WAM/manual COMPLETED non-latest": "200 package",
        "WAM/manual PAIRED latest": "200 package",
        "WAM/manual PAIRED non-latest": "200 package",
        "WAM/standard COMPLETED latest": "200 package",
        "WAM/standard COMPLETED non-latest": "200 package",
        "WAM/standard PAIRED latest": "200 package",
        "WAM/standard PAIRED non-latest": "200 package",
      }
    `);
  });

  test("IN_PROGRESS behaves exactly like PAIRED for every configuration", async () => {
    for (const c of CONFIGS) {
      for (const latest of [true, false]) {
        const scenario = { type: c.type, rrMode: c.rrMode, roundNumber: 2, latest: latest ? 2 : 3 };
        const paired = outcome(await del({ ...scenario, status: "PAIRED" }));
        const inProgress = outcome(await del({ ...scenario, status: "IN_PROGRESS" }));
        expect(inProgress, `${c.label} ${latest}`).toBe(paired);
      }
    }
  });

  test("the early COMPLETED guard answers before the latest-round query (SWISS)", async () => {
    await del({ type: "SWISS", status: "COMPLETED", roundNumber: 2, latest: 3 });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":2,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
      ]
    `);
  });

  test("SWISS_TEAM COMPLETED + non-latest: the latest-round guard runs first", async () => {
    const res = await del({ type: "SWISS_TEAM", status: "COMPLETED", roundNumber: 2, latest: 3 });
    expect(res.body).toEqual({ error: "canOnlyDeleteLatestRound" });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":2,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
      ]
    `);
  });

  test("the latest-round query looks at non-PENDING rounds only", async () => {
    await del({ type: "SWISS" });
    expect(recorder.log.find((l) => l.startsWith("db.round.findFirst"))).toMatchInlineSnapshot(`"db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}"`);
  });

  test("MARKED PIN: a PENDING placeholder round above the latest played round cannot be deleted in a latest-only type", async () => {
    const res = await del({ type: "SWISS", status: "PENDING", roundNumber: 4, latest: 3 });
    expect(res.body).toEqual({ error: "canOnlyDeleteLatestRound" });
  });

  test("with no non-PENDING round at all, the latest-only rule lets any round go", async () => {
    const res = await del({ type: "KNOCKOUT", status: "PENDING", roundNumber: 2, latest: null });
    expect(res.status).toBe(200);
  });

  test("MARKED PIN: manual RR / RR_TEAM may delete a round in the MIDDLE of the schedule", async () => {
    for (const type of ["ROUND_ROBIN", "RR_TEAM"]) {
      const res = await del({ type, rrMode: "manual", roundNumber: 2, latest: 5 });
      expect(outcome(res)).toBe("200 single");
    }
  });

  test("404 roundNotFound before the tournament is read", async () => {
    setup({ type: "SWISS" });
    recorder.on("db.round.findUnique", () => null);
    const { DELETE } = await import("../route");
    const res = (await DELETE({ json: async () => ({}) } as unknown as Request, {
      params: Promise.resolve({ id: "t1", roundNumber: "3" }),
    })) as unknown as Res;
    expect(res).toEqual({ status: 404, body: { error: "roundNotFound" } });
    expect(recorder.log).toHaveLength(1);
  });
});

describe("DELETE round — FIDE mode", () => {
  test("ACTIVE + recorded results + no body → 409 FIDE_MODE_LOCKED; no backup, no audit, no transaction", async () => {
    const res = await del({ type: "SWISS", fideMode: "ACTIVE", recorded: 3 });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "fideModeActionBlocked", code: "FIDE_MODE_LOCKED" });
    expect(res.jsonCalls).toBe(1);
    // The results query excludes the bye codes stamped at pairing time.
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":3,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "db.pairing.count {"where":{"result":{"notIn":["NOT_PLAYED","BYE","HALF_POINT_BYE","ZERO_POINT_BYE"]},"roundId":"round-3"}}",
      ]
    `);
  });

  test("breakGlass must be the boolean true", async () => {
    for (const breakGlass of ["true", 1, false, null]) {
      const res = await del({ type: "SWISS", fideMode: "ACTIVE", recorded: 3 }, { breakGlass });
      expect(res.status, String(breakGlass)).toBe(409);
    }
  });

  test("breakGlass: revokeFideMode runs INSIDE the delete transaction, after round.delete and the audit entry", async () => {
    const res = await del({ type: "SWISS", fideMode: "ACTIVE", recorded: 3 }, { breakGlass: true });
    expect(res).toMatchObject({ status: 200, body: { success: true } });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":3,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "db.pairing.count {"where":{"result":{"notIn":["NOT_PLAYED","BYE","HALF_POINT_BYE","ZERO_POINT_BYE"]},"roundId":"round-3"}}",
        "createAutoBackup ["t1","ROUND_DELETION",3]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]",
        "tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]",
        "tx.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "tx.round.delete {"where":{"id":"round-3"}}",
        "tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "logAudit ROUND_DELETED (tx)",
        "revokeFideMode ["tx","t1",{"id":"u1","kind":"USER"},"ROUND_DELETION"]",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1",null,{"scheduleChanged":true}]",
      ]
    `);
  });

  // Global lock order (src/lib/rounds/lock.ts): the round row before the
  // tournament row. The break-glass revoke updates the tournament row; a
  // colour swap or pairing edit with break-glass on the same round holds the
  // round row and then revokes — tournament-then-round here would deadlock
  // with it. The round lock (lockRoundForDelete, FOR UPDATE) opens the
  // transaction, the deletion follows, the revoke comes last.
  test("breakGlass: the round row is locked and deleted before the revoke touches the tournament row", async () => {
    const res = await del({ type: "SWISS", fideMode: "ACTIVE", recorded: 3 }, { breakGlass: true });
    expect(res.status).toBe(200);
    const begin = recorder.log.indexOf("db.$transaction:begin");
    expect(recorder.log[begin + 1]).toBe('tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]');
    const deletion = recorder.log.indexOf('tx.round.delete {"where":{"id":"round-3"}}');
    expect(deletion).toBeGreaterThan(begin + 1);
    expect(recorder.log.findIndex((l) => l.startsWith("revokeFideMode"))).toBeGreaterThan(deletion);
  });

  test("a round with no recorded results (only byes) skips the revoke and never reads the body", async () => {
    const res = await del({ type: "SWISS", fideMode: "ACTIVE", recorded: 0 }, { breakGlass: true });
    expect(res.status).toBe(200);
    expect(res.jsonCalls).toBe(0);
    expect(recorder.log.some((l) => l.startsWith("revokeFideMode"))).toBe(false);
  });

  test("fideMode NONE / REVOKED: no results query at all", async () => {
    for (const fideMode of ["NONE", "REVOKED"]) {
      await del({ type: "SWISS", fideMode, recorded: 3 });
      expect(recorder.log.some((l) => l.startsWith("db.pairing.count"))).toBe(false);
    }
  });

  test("MARKED PIN: break-glass on ACTIVE for each type — only the Swiss/knockout branch revokes", async () => {
    // Enable-validation only lets SWISS be ACTIVE, so the other rows are
    // unreachable in practice. Today the RR / RR_TEAM / SWISS_TEAM / WAM
    // branches delete WITHOUT revoking (fideMode would stay ACTIVE).
    const revoked: Record<string, string> = {};
    for (const c of CONFIGS.filter((x) => x.type !== null)) {
      const res = await del(
        { type: c.type, rrMode: c.rrMode, fideMode: "ACTIVE", recorded: 3 },
        { breakGlass: true },
      );
      revoked[c.label] = `${outcome(res)}${
        recorder.log.some((l) => l.startsWith("revokeFideMode")) ? " + revoke" : ""
      }`;
    }
    expect(revoked).toMatchInlineSnapshot(`
      {
        "KNOCKOUT": "200 single + revoke",
        "KNOCKOUT_TEAM": "200 single + revoke",
        "ROUND_ROBIN/manual": "200 single",
        "ROUND_ROBIN/scheveningen": "200 package",
        "ROUND_ROBIN/simultaneous": "200 package",
        "ROUND_ROBIN/standard": "200 package",
        "RR_TEAM/manual": "200 single",
        "RR_TEAM/standard": "200 package",
        "SWISS": "200 single + revoke",
        "SWISS_TEAM": "200 single",
        "WAM/manual": "200 package",
        "WAM/standard": "200 package",
      }
    `);
  });

  test("the FIDE check runs after the rejection guards: a non-latest round answers 400, not 409", async () => {
    const res = await del({ type: "SWISS", fideMode: "ACTIVE", recorded: 3, roundNumber: 2, latest: 3 });
    expect(res.body).toEqual({ error: "canOnlyDeleteLatestRound" });
    expect(recorder.log.some((l) => l.startsWith("db.pairing.count"))).toBe(false);
  });
});

describe("DELETE round — audit, backup and statement order per branch", () => {
  test.each(CONFIGS)("$label: ROUND_DELETED audit (inside the transaction, after the deletion) carries the type", async (c) => {
    await del({ type: c.type, rrMode: c.rrMode, status: "PAIRED" });
    expect(logAudit).toHaveBeenCalledTimes(1);
    const [args, tx] = vi.mocked(logAudit).mock.calls[0];
    expect(recorder.isTx(tx)).toBe(true);
    expect(args).toEqual({
      tournamentId: "t1",
      actor: { kind: "USER", id: "u1" },
      type: "ROUND_DELETED",
      entity: { type: "round", id: "3" },
      before: { roundNumber: 3, status: "PAIRED" },
      meta: { tournamentType: c.type },
    });
  });

  test("Swiss/knockout branch (SWISS, KNOCKOUT, KNOCKOUT_TEAM): rounds remain", async () => {
    const logs: Record<string, string[]> = {};
    for (const type of ["SWISS", "KNOCKOUT", "KNOCKOUT_TEAM"]) {
      await del({ type, remaining: 2 });
      logs[type] = [...recorder.log];
    }
    expect(logs.KNOCKOUT).toEqual(logs.SWISS);
    expect(logs.KNOCKOUT_TEAM).toEqual(logs.SWISS);
    expect(logs.SWISS).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":3,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "createAutoBackup ["t1","ROUND_DELETION",3]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]",
        "tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]",
        "tx.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "tx.round.delete {"where":{"id":"round-3"}}",
        "tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "logAudit ROUND_DELETED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1",null,{"scheduleChanged":true}]",
      ]
    `);
  });

  test("Swiss/knockout branch: the last round gone → tournament back to SETUP inside the transaction", async () => {
    await del({ type: "SWISS", remaining: 0 });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":3,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "createAutoBackup ["t1","ROUND_DELETION",3]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]",
        "tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]",
        "tx.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "tx.round.delete {"where":{"id":"round-3"}}",
        "tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.tournament.update {"data":{"completedAt":null,"status":"SETUP"},"where":{"id":"t1"}}",
        "logAudit ROUND_DELETED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1",null,{"scheduleChanged":true}]",
      ]
    `);
  });

  test("SWISS_TEAM branch: latest-round query, single delete, no revoke", async () => {
    await del({ type: "SWISS_TEAM", remaining: 0 });
    expect(recorder.log).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":3,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "createAutoBackup ["t1","ROUND_DELETION",3]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]",
        "tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]",
        "tx.round.findFirst {"orderBy":{"roundNumber":"desc"},"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "tx.round.delete {"where":{"id":"round-3"}}",
        "tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.tournament.update {"data":{"completedAt":null,"status":"SETUP"},"where":{"id":"t1"}}",
        "logAudit ROUND_DELETED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1",null,{"scheduleChanged":true}]",
      ]
    `);
  });

  test("manual RR and manual RR_TEAM share one statement order (no latest-round query)", async () => {
    const logs: string[][] = [];
    for (const type of ["ROUND_ROBIN", "RR_TEAM"]) {
      await del({ type, rrMode: "manual", remaining: 0 });
      logs.push([...recorder.log]);
    }
    expect(logs[1]).toEqual(logs[0]);
    expect(logs[0]).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":3,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findMany {"orderBy":{"roundNumber":"asc"},"select":["id","pairingSystem","pairings","stageId","status","teamPairings"],"where":{"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "createAutoBackup ["t1","ROUND_DELETION",3]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "status" FROM "Round" WHERE "id" = ? FOR UPDATE ["round-3"]",
        "tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]",
        "tx.onlineGame.count {"where":{"roundId":"round-3","status":{"in":["ACTIVE","PAUSED"]}}}",
        "tx.round.delete {"where":{"id":"round-3"}}",
        "tx.round.count {"where":{"status":{"not":"PENDING"},"tournamentId":"t1"}}",
        "tx.tournament.update {"data":{"completedAt":null,"status":"SETUP"},"where":{"id":"t1"}}",
        "logAudit ROUND_DELETED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1",null,{"scheduleChanged":true}]",
      ]
    `);
  });

  test("package branches (standard/scheveningen/simultaneous RR, standard RR_TEAM, WAM in any rrMode) share one statement order", async () => {
    const logs: string[][] = [];
    for (const s of [
      { type: "ROUND_ROBIN", rrMode: "standard" },
      { type: "ROUND_ROBIN", rrMode: "scheveningen" },
      { type: "ROUND_ROBIN", rrMode: "simultaneous" },
      { type: "RR_TEAM", rrMode: "standard" },
      { type: "WAM", rrMode: "standard" },
      { type: "WAM", rrMode: "manual" },
    ]) {
      await del({ ...s, status: "COMPLETED", roundNumber: 1, latest: 5 });
      logs.push([...recorder.log]);
    }
    for (const log of logs) expect(log).toEqual(logs[0]);
    // The package delete never counts the remaining rounds; SETUP is unconditional.
    expect(logs[0]).toMatchInlineSnapshot(`
      [
        "db.round.findUnique {"where":{"tournamentId_roundNumber":{"roundNumber":1,"tournamentId":"t1"}}}",
        "db.tournament.findUnique {"select":["_count","fideMode","rrMode","type"],"where":{"id":"t1"}}",
        "db.round.findMany {"orderBy":{"roundNumber":"asc"},"select":["id","pairingSystem","pairings","stageId","status","teamPairings"],"where":{"tournamentId":"t1"}}",
        "db.onlineGame.count {"where":{"status":{"in":["ACTIVE","PAUSED"]},"tournamentId":"t1"}}",
        "createAutoBackup ["t1","ROUND_DELETION",1]",
        "db.$transaction:begin",
        "tx.$queryRaw SELECT "id" FROM "Round" WHERE "tournamentId" = ? ORDER BY "roundNumber" FOR UPDATE ["t1"]",
        "tx.$queryRaw SELECT "type" FROM "Tournament" WHERE "id" = ? FOR NO KEY UPDATE ["t1"]",
        "tx.round.findUnique {"select":["status"],"where":{"id":"round-1"}}",
        "tx.onlineGame.count {"where":{"status":{"in":["ACTIVE","PAUSED"]},"tournamentId":"t1"}}",
        "tx.round.findMany {"select":["id"],"where":{"status":{"in":["IN_PROGRESS","COMPLETED"]},"tournamentId":"t1"}}",
        "tx.round.deleteMany {"where":{"tournamentId":"t1"}}",
        "tx.tournament.update {"data":{"completedAt":null,"status":"SETUP"},"where":{"id":"t1"}}",
        "logAudit ROUND_DELETED (tx)",
        "db.$transaction:commit",
        "syncTournamentStatus ["t1",null,{"scheduleChanged":true}]",
      ]
    `);
  });
});
