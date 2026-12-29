/**
 * Another tournament's backup over a running one (altbach-day FINDING-26):
 * the uploaded-file restore asks first — the explained, overridable
 * RESTORE_OTHER_TOURNAMENT naming both tournaments (name, type, players,
 * rounds), with "import as a new tournament" as the way out. Nothing is
 * backed up, audited or restored until the arbiter accepts. Accepted, the
 * restore runs (BEFORE_RESTORE snapshot first, BLOCK_OVERRIDDEN audited) and
 * restores no profile links (`sameTournament: false`, the user-link rule of
 * src/lib/backup-fields.ts). The tournament's own backup — its id, or for an
 * older backup its type and name, or any stored backup — restores at once,
 * profile links included.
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
  createAutoBackup: vi.fn(async () => null),
  createRestoreSafetyBackup: vi.fn(async () => "safety-backup"),
}));
vi.mock("@/lib/backup-restore", () => ({ restoreTournamentFromBackup: vi.fn(async () => undefined) }));

const db = vi.hoisted(() => ({
  tournament: { findUnique: vi.fn() },
  tournamentBackup: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));

import { requireTournamentAccess } from "@/lib/auth-helpers";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { restoreTournamentFromBackup, type RestoreTournamentOptions } from "@/lib/backup-restore";
import { logAudit } from "@/lib/audit";
import { POST as restoreUpload } from "../route";
import { POST as restoreStored } from "../../backups/[backupId]/route";

type Res = { status: number; body: Record<string, unknown> };

const U10 = { id: "t1", name: "WJPT U10", type: "SWISS", dateFrom: new Date("2026-04-11T00:00:00.000Z"), isTestCopy: false, _count: { players: 21, roundsList: 3 } };

function backup(tournament: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    version: "1.1",
    exportedAt: "2026-12-03T10:00:00.000Z",
    tournament: {
      status: "SETUP",
      timeControlType: "STANDARD",
      rounds: 3,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
      ...tournament,
    },
    players: Array.from({ length: 8 }, (_, i) => ({ startingRank: i + 1, name: `P${i + 1}` })),
    rounds: [],
    ...extra,
  };
}

const OTHER_WAM = backup({ id: "t-other", name: "Other WAM", type: "WAM" });

function upload(body: unknown, query = ""): Promise<Res> {
  return restoreUpload(
    new Request(`http://x/api/tournaments/t1/restore${query}`, { method: "POST", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: "t1" }) },
  ) as unknown as Promise<Res>;
}

function stored(data: unknown): Promise<Res> {
  db.tournamentBackup.findUnique.mockResolvedValue({ id: "b1", tournamentId: "t1", data });
  return restoreStored(new Request("http://x/api/tournaments/t1/backups/b1", { method: "POST" }), {
    params: Promise.resolve({ id: "t1", backupId: "b1" }),
  }) as unknown as Promise<Res>;
}

/** The options the route handed to the restore. */
function restoreOptions(): RestoreTournamentOptions {
  return vi.mocked(restoreTournamentFromBackup).mock.calls[0][3] as RestoreTournamentOptions;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  db.tournament.findUnique.mockResolvedValue(U10);
});

describe("an uploaded backup of another tournament", () => {
  test("→ 409 RESTORE_OTHER_TOURNAMENT naming both; nothing backed up, audited or restored", async () => {
    const res = await upload(OTHER_WAM);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("RESTORE_OTHER_TOURNAMENT");
    expect(res.body.error).toBe("tournamentApi.restoreOtherTournament");
    const block = res.body.block as Record<string, unknown>;
    expect(block).toMatchObject({ code: "RESTORE_OTHER_TOURNAMENT", overridable: true, ack: "RESTORE_OTHER_TOURNAMENT" });
    for (const fragment of ['"name":"WJPT U10"', '"type":"SWISS"', '"players":21', '"rounds":3', '"backupName":"Other WAM"', '"backupType":"WAM"', '"backupPlayers":8', '"backupRounds":0']) {
      expect(block.reason).toContain(fragment);
    }
    expect(block.workarounds).toEqual([expect.objectContaining({ id: "importAsNewTournament", kind: "action" })]);
    expect(restoreTournamentFromBackup).not.toHaveBeenCalled();
    expect(createRestoreSafetyBackup).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  test.each([
    ["acknowledge: [code]", { acknowledge: ["RESTORE_OTHER_TOURNAMENT"] }, ""],
    ["?ack=code", {}, "?ack=RESTORE_OTHER_TOURNAMENT"],
  ])("accepted (%s) → restored after the snapshot, without profile links, override audited", async (_l, ack, query) => {
    const res = await upload({ ...OTHER_WAM, ...ack }, query);
    expect(res.status).toBe(200);
    expect(createRestoreSafetyBackup).toHaveBeenCalledWith("t1");
    expect(restoreTournamentFromBackup).toHaveBeenCalledTimes(1);
    const options = restoreOptions();
    expect(options.sameTournament).toBe(false);
    await options.beforeDelete!({} as never);
    expect(vi.mocked(logAudit).mock.calls.map((c) => (c[0] as { type: string }).type)).toEqual([
      "TOURNAMENT_RESTORED",
      "BLOCK_OVERRIDDEN",
    ]);
    expect((vi.mocked(logAudit).mock.calls[1][0] as { meta: Record<string, unknown> }).meta).toMatchObject({
      block: "RESTORE_OTHER_TOURNAMENT",
      action: "restoreBackup",
      backupName: "Other WAM",
    });
  });

  test("an older backup (no id) of another type or name is another tournament's", async () => {
    expect((await upload(backup({ name: "WJPT U10", type: "WAM" }))).status).toBe(409);
    expect((await upload(backup({ name: "WJPT U12", type: "SWISS" }))).status).toBe(409);
    expect(restoreTournamentFromBackup).not.toHaveBeenCalled();
  });
});

describe("the tournament's own backup restores at once, profile links included", () => {
  test.each([
    ["uploaded, naming this tournament", () => upload(backup({ id: "t1", name: "Renamed since", type: "SWISS" }))],
    // Decision D7-2: an older upload is this tournament's own only with its start date too.
    ["uploaded, older (no id), same type, name and start date", () => upload(backup({ name: "WJPT U10", type: "SWISS", dateFrom: "2026-04-11T00:00:00.000Z" }))],
    ["stored, older (no id), even of another name", () => stored(backup({ name: "Renamed since", type: "SWISS" }))],
  ])("%s", async (_l, run) => {
    const res = await run();
    expect(res.status).toBe(200);
    expect(restoreOptions().sameTournament).toBe(true);
  });

  // Decision D7-2: name and type alone are no proof (last year's edition has them too).
  test.each([
    ["no start date in the file", {}],
    ["last year's start date", { dateFrom: "2025-04-12T00:00:00.000Z" }],
    ["an unreadable start date", { dateFrom: "soon" }],
  ])("uploaded, older (no id), same type and name but %s: asked first (409), then restored without links", async (_l, extra) => {
    const data = backup({ name: "WJPT U10", type: "SWISS", ...extra });
    const res = await upload(data);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "RESTORE_OTHER_TOURNAMENT" });
    const accepted = await upload(data, "?ack=RESTORE_OTHER_TOURNAMENT");
    expect(accepted.status).toBe(200);
    expect(restoreOptions().sameTournament).toBe(false);
  });

  test("a stored backup naming another tournament restores without profile links", async () => {
    const res = await stored(OTHER_WAM);
    expect(res.status).toBe(200);
    expect(restoreOptions().sameTournament).toBe(false);
  });
});

// Decision D7-1: an older backup whose games cannot be told apart is refused
// with an explained 400 (never restored with one player's games given to the other).
describe("an older backup with two players of one starting rank", () => {
  const ambiguous = backup({ id: "t1", name: "WJPT U10", type: "SWISS" }, {
    players: [{ startingRank: 1, name: "Anna" }, { startingRank: 1, name: "Ben" }, { startingRank: 2, name: "Cara" }],
  });

  test.each([
    ["uploaded", () => upload(ambiguous)],
    ["stored", () => stored(ambiguous)],
  ])("%s: 400 naming the rank, nothing restored", async (_l, run) => {
    const res = await run();
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("share starting rank 1");
    expect(restoreTournamentFromBackup).not.toHaveBeenCalled();
  });

  test("the same file written by a new version (refRank per player) restores", async () => {
    const res = await upload({
      ...ambiguous,
      players: [{ startingRank: 1, refRank: 1, name: "Anna" }, { startingRank: 1, refRank: 2, name: "Ben" }, { startingRank: 2, refRank: 3, name: "Cara" }],
    });
    expect(res.status).toBe(200);
  });
});
