/**
 * Review F7(c) (decision 11, suspected bug ii): FIDE mode allows the Swiss
 * system only, so a stage that pairs another system is never added to a
 * tournament whose FIDE mode is ACTIVE without asking — POST /stages and
 * POST /stages/from-preset answer the explained 409 STAGE_FIDE_MODE (FIDE
 * family: its acceptance is the FIDE break-glass, `breakGlass: true` /
 * `acknowledge: ["FIDE_MODE_LOCKED"]` / `?ack=FIDE_MODE_LOCKED`), which
 * revokes FIDE mode for good in the transaction that writes the stage. The
 * stage PATCH cannot change a stage's system (stageSystemImmutable), and the
 * type conversion that appends a knockout stage asks CONVERT_FIDE_MODE
 * (src/lib/tournament-conversion.ts) — both pinned elsewhere.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns}.${key}`) }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1", role: "ARBITER" } } })),
  requireTournamentReadAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
}));
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/stages/groups", async (orig) => ({
  ...(await orig<typeof import("@/lib/stages/groups")>()),
  syncStageGroups: vi.fn(async () => undefined),
}));
const logAudit = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock("@/lib/audit", async (orig) => ({
  ...(await orig<typeof import("@/lib/audit")>()),
  logAudit: (...a: unknown[]) => logAudit(...a),
}));

let fideMode = "ACTIVE";
const writes: string[] = [];
const stageCreate = vi.fn(async (args: { data: Record<string, unknown> }) => {
  writes.push(`stage.create ${String(args.data.pairingSystem)}`);
  return { id: `s${writes.length}`, ...args.data };
});
const tournamentUpdate = vi.fn(async (args: { data: Record<string, unknown> }) => {
  writes.push(`tournament.update ${JSON.stringify(Object.keys(args.data))}`);
  return {};
});
const tx = {
  stage: { create: stageCreate, deleteMany: vi.fn(async () => ({ count: 1 })) },
  tournament: { update: tournamentUpdate },
};
vi.mock("@/lib/db", () => ({
  db: {
    tournament: {
      findUnique: vi.fn(async () => ({ status: "SETUP", fideMode, type: "SWISS" })),
    },
    round: { findFirst: vi.fn(async () => null) },
    stage: {
      findMany: vi.fn(async () => [
        {
          id: "s0",
          index: 0,
          pairingSystem: "SWISS",
          transitionRule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
          config: { pairingSystem: "SWISS" },
          _count: { groups: 0 },
        },
      ]),
    },
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
      writes.push("begin");
      const out = await fn(tx);
      writes.push("commit");
      return out;
    }),
  },
}));

import { POST as createStage } from "../route";
import { POST as fromPreset } from "../from-preset/route";

type Res = { body: Record<string, unknown>; status: number };
const params = Promise.resolve({ id: "t1" });
const call = (handler: typeof createStage, url: string, body: unknown) =>
  handler(new Request(url, { method: "POST", body: JSON.stringify(body) }), { params }) as unknown as Promise<Res>;

const KO_STAGE = {
  name: "Final",
  rounds: 0,
  config: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
  transitionRule: null,
};
const SWISS_STAGE = { name: "More Swiss", rounds: 3, config: { pairingSystem: "SWISS" }, transitionRule: null };

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  fideMode = "ACTIVE";
});

describe("POST /stages under FIDE mode", () => {
  test("a knockout stage: 409 STAGE_FIDE_MODE (the FIDE break-glass), nothing written", async () => {
    const res = await call(createStage, "http://x/api/tournaments/t1/stages", KO_STAGE);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: "STAGE_FIDE_MODE",
      block: { code: "STAGE_FIDE_MODE", overridable: true, ack: "FIDE_MODE_LOCKED" },
    });
    expect(writes).toEqual([]);
  });

  test.each([
    ["breakGlass: true", { ...KO_STAGE, breakGlass: true }, ""],
    ["acknowledge", { ...KO_STAGE, acknowledge: ["FIDE_MODE_LOCKED"] }, ""],
    ["?ack=", KO_STAGE, "?ack=FIDE_MODE_LOCKED"],
  ])("accepted (%s): the stage is created and FIDE mode revoked in the same transaction", async (_label, body, query) => {
    const res = await call(createStage, `http://x/api/tournaments/t1/stages${query}`, body);
    expect(res.status).toBe(201);
    expect(writes).toEqual(["begin", "stage.create KNOCKOUT", 'tournament.update ["fideMode","fideModeRevokedAt"]', "commit"]);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "FIDE_MODE_REVOKED", meta: { action: "STAGE_SYSTEM", breakGlass: true } }),
      tx,
    );
  });

  test("a Swiss stage is no FIDE question; without FIDE mode a knockout stage is created as before", async () => {
    expect((await call(createStage, "http://x/api/tournaments/t1/stages", SWISS_STAGE)).status).toBe(201);
    fideMode = "REVOKED";
    expect((await call(createStage, "http://x/api/tournaments/t1/stages", KO_STAGE)).status).toBe(201);
    expect(tournamentUpdate).not.toHaveBeenCalled();
  });
});

describe("POST /stages/from-preset under FIDE mode", () => {
  test.each(["SWISS_TO_KO", "SWISS_TO_PLACEMENT", "GROUPS_TO_KO"])("%s: 409 STAGE_FIDE_MODE, nothing written", async (preset) => {
    const res = await call(fromPreset, "http://x/api/tournaments/t1/stages/from-preset", { preset, registrationCount: 16 });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe("STAGE_FIDE_MODE");
    expect(writes).toEqual([]);
  });

  test("accepted: the pipeline is written and FIDE mode revoked in its transaction", async () => {
    const res = await call(fromPreset, "http://x/api/tournaments/t1/stages/from-preset?ack=FIDE_MODE_LOCKED", {
      preset: "SWISS_TO_KO",
      registrationCount: 16,
    });
    expect(res.status).toBe(201);
    expect(writes.at(-2)).toBe('tournament.update ["fideMode","fideModeRevokedAt"]');
    expect(writes.at(-1)).toBe("commit");
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ type: "FIDE_MODE_REVOKED" }), tx);
  });
});
