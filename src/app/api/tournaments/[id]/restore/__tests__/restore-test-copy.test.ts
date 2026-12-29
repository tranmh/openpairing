/**
 * A test copy's backup never restores over a real tournament
 * (docs/plans/arbiter-flexibility.md, Phase 6 — final review finding 16).
 *
 * A test copy holds random or practice results; its backup carries
 * `tournament.isTestCopy: true`. Restoring it over a real tournament would put
 * those invented games into real standings, ratings and player profiles. Both
 * restore routes — the uploaded file (`POST …/restore`) and the stored backup
 * (`POST …/backups/[backupId]`) — answer the explained
 * RESTORE_TEST_COPY_OVER_REAL block: class ii, never overridable, whatever
 * acknowledgement or legacy alias the request carries, and nothing is backed
 * up, audited or restored. The way out is importing the backup as a new
 * tournament (it becomes a test copy there).
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("next/server", () => ({
  NextResponse: class {
    static json(body: unknown, init?: { status?: number }) {
      return { body, status: init?.status ?? 200 };
    }
    constructor(
      readonly body: unknown,
      readonly init?: unknown,
    ) {}
  },
}));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(),
  requireConfigPermission: vi.fn(async () => null),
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
vi.mock("@/lib/notify/notify-admin", () => ({ notifyAdmin: vi.fn(async () => undefined) }));
vi.mock("@/lib/backup", () => ({
  createAutoBackup: vi.fn(async () => "auto-backup"),
  createRestoreSafetyBackup: vi.fn(async () => "safety-backup"),
}));
vi.mock("@/lib/backup-restore", () => ({ restoreTournamentFromBackup: vi.fn(async () => undefined) }));

const db = vi.hoisted(() => ({
  tournament: { findUnique: vi.fn() },
  tournamentBackup: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createAutoBackup, createRestoreSafetyBackup } from "@/lib/backup";
import { restoreTournamentFromBackup } from "@/lib/backup-restore";
import { logAudit } from "@/lib/audit";
import { POST as restoreUpload } from "../route";
import { POST as restoreStored } from "../../backups/[backupId]/route";

type Res = { status: number; body: Record<string, unknown> };

function backup(isTestCopy: boolean | undefined, extra: Record<string, unknown> = {}) {
  return {
    version: "1",
    exportedAt: "2026-11-30T10:00:00.000Z",
    tournament: {
      name: isTestCopy ? "Spring Open (Test)" : "Spring Open",
      type: "SWISS",
      // An older upload (no id) is the tournament's own by name, type and start date.
      dateFrom: "2026-04-11T00:00:00.000Z",
      status: "IN_PROGRESS",
      timeControlType: "STANDARD",
      rounds: 5,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      ...(isTestCopy === undefined ? {} : { isTestCopy }),
    },
    players: [{ startingRank: 1, name: "A" }],
    ...extra,
  };
}

/** A backup that names the tournament it was taken of (every backup written since FINDING-26). */
function withId<B extends { tournament: Record<string, unknown> }>(b: B, id: string): B {
  return { ...b, tournament: { ...b.tournament, id } };
}

// `type` and the counts: the RESTORE_OTHER_TOURNAMENT check (restore-other-tournament.test.ts).
const realTarget = { id: "t1", name: "Spring Open", type: "SWISS", dateFrom: new Date("2026-04-11T00:00:00.000Z"), isTestCopy: false, _count: { players: 1, roundsList: 0 } };
const testCopyTarget = { id: "t1", name: "Spring Open (Test)", type: "SWISS", dateFrom: new Date("2026-04-11T00:00:00.000Z"), isTestCopy: true, _count: { players: 1, roundsList: 0 } };

function upload(body: unknown, query = ""): Promise<Res> {
  return restoreUpload(
    new Request(`http://x/api/tournaments/t1/restore${query}`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "t1" }) },
  ) as unknown as Promise<Res>;
}

function stored(data: unknown, query = "", body?: unknown): Promise<Res> {
  db.tournamentBackup.findUnique.mockResolvedValue({ id: "b1", tournamentId: "t1", data });
  return restoreStored(
    new Request(`http://x/api/tournaments/t1/backups/b1${query}`, {
      method: "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ id: "t1", backupId: "b1" }) },
  ) as unknown as Promise<Res>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  db.tournament.findUnique.mockResolvedValue(realTarget);
});

/** Every acknowledgement spelling the block mechanism knows, and then some. */
const ACK_BODY = {
  acknowledge: ["RESTORE_TEST_COPY_OVER_REAL", "FORCE_COMPLETE_ROUND", "TOURNAMENT_COMPLETED", "FIDE_MODE_LOCKED"],
  breakGlass: true,
  force: true,
};
const ALIASES: [string, Record<string, unknown>, string][] = [
  ["no acknowledgement", {}, ""],
  ["acknowledge: [code]", { acknowledge: ["RESTORE_TEST_COPY_OVER_REAL"] }, ""],
  ["?ack=code", {}, "?ack=RESTORE_TEST_COPY_OVER_REAL"],
  ["?force=1", {}, "?force=1"],
  ["breakGlass: true", { breakGlass: true }, ""],
  ["every ack at once", ACK_BODY, "?ack=RESTORE_TEST_COPY_OVER_REAL,FORCE_COMPLETE_ROUND&force=1&manual=1"],
];

function expectBlock(res: Res) {
  expect(res.status).toBe(409);
  expect(res.body.code).toBe("RESTORE_TEST_COPY_OVER_REAL");
  expect(res.body.error).toBe("tournamentApi.restoreTestCopyOverReal");
  const block = res.body.block as Record<string, unknown>;
  expect(block).toMatchObject({
    code: "RESTORE_TEST_COPY_OVER_REAL",
    overridable: false,
    ack: null,
    consequence: null,
  });
  expect(block.reason).toContain("Spring Open");
  expect(block.workarounds).toEqual([
    expect.objectContaining({ id: "importAsNewTournament", kind: "action" }),
  ]);
  expect(restoreTournamentFromBackup).not.toHaveBeenCalled();
  expect(createAutoBackup).not.toHaveBeenCalled();
  expect(createRestoreSafetyBackup).not.toHaveBeenCalled();
  expect(logAudit).not.toHaveBeenCalled();
}

describe("uploaded backup (POST …/restore): a test copy's backup over a real tournament", () => {
  test.each(ALIASES)("%s → 409 RESTORE_TEST_COPY_OVER_REAL, nothing restored", async (_label, ack, query) => {
    expectBlock(await upload(backup(true, ack), query));
  });

  test("the target's flag is read from its database row", async () => {
    await upload(backup(true));
    expect(db.tournament.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "t1" }, select: expect.objectContaining({ isTestCopy: true }) }),
    );
  });
});

describe("stored backup (POST …/backups/[backupId]): a test copy's backup over a real tournament", () => {
  test.each(ALIASES)("%s → 409 RESTORE_TEST_COPY_OVER_REAL, nothing restored", async (_label, ack, query) => {
    expectBlock(await stored(backup(true), query, ack));
  });
});

describe("what still restores", () => {
  test.each([
    ["a real backup over a real tournament", backup(false), realTarget],
    ["an older backup without the flag over a real tournament", backup(undefined), realTarget],
    ["a test copy's backup over a test copy", backup(true), testCopyTarget],
    // The test copy's own backup, taken before it was flagged (its id names it).
    ["a real backup over a test copy (it stays a test copy)", withId(backup(false), "t1"), testCopyTarget],
  ])("%s", async (_label, data, target) => {
    db.tournament.findUnique.mockResolvedValue(target);
    const viaUpload = await upload(data);
    expect(viaUpload.status).toBe(200);
    const viaStored = await stored(data);
    expect(viaStored.status).toBe(200);
    expect(restoreTournamentFromBackup).toHaveBeenCalledTimes(2);
  });
});
