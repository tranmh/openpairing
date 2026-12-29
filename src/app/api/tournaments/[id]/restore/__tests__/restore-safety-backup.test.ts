/**
 * Both restore routes keep the restore undoable (final review finding 16):
 * the current state is stored as a BEFORE_RESTORE backup first
 * (`createRestoreSafetyBackup`, independent of the `autoBackup` setting), and
 * a snapshot that cannot be written refuses the restore (500) instead of
 * replacing the tournament without a way back. The uploaded-file restore took
 * no snapshot at all; the stored-backup restore took one only with
 * auto-backups switched on, and silently went on when it failed.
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
  getTranslations: vi.fn(async (ns?: string) => (key: string) => `${ns ?? ""}.${key}`),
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
import { createAutoBackup, createRestoreSafetyBackup } from "@/lib/backup";
import { restoreTournamentFromBackup } from "@/lib/backup-restore";
import { POST as restoreUpload } from "../route";
import { POST as restoreStored } from "../../backups/[backupId]/route";

type Res = { status: number; body: Record<string, unknown> };

const BACKUP = {
  version: "1",
  exportedAt: "2026-11-30T10:00:00.000Z",
  tournament: {
    name: "Spring Open",
    type: "SWISS",
    // An older upload (no id) is the tournament's own by name, type and start date.
    dateFrom: "2026-04-11T00:00:00.000Z",
    status: "IN_PROGRESS",
    timeControlType: "STANDARD",
    rounds: 5,
    ratedFide: false,
    ratedNational: false,
    pointsForBye: 1,
  },
  players: [{ startingRank: 1, name: "A" }],
};

const ROUTES: [string, () => Promise<Res>][] = [
  [
    "uploaded file (POST …/restore)",
    () =>
      restoreUpload(
        new Request("http://x/api/tournaments/t1/restore", { method: "POST", body: JSON.stringify(BACKUP) }),
        { params: Promise.resolve({ id: "t1" }) },
      ) as unknown as Promise<Res>,
  ],
  [
    "stored backup (POST …/backups/[backupId])",
    () =>
      restoreStored(new Request("http://x/api/tournaments/t1/backups/b1", { method: "POST" }), {
        params: Promise.resolve({ id: "t1", backupId: "b1" }),
      }) as unknown as Promise<Res>,
  ],
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireTournamentAccess).mockResolvedValue({
    permission: "OWNER",
    session: { user: { id: "u1" } },
  } as never);
  db.tournament.findUnique.mockResolvedValue({
    id: "t1",
    name: "Spring Open",
    type: "SWISS",
    dateFrom: new Date("2026-04-11T00:00:00.000Z"),
    isTestCopy: false,
    _count: { players: 1, roundsList: 0 },
  });
  db.tournamentBackup.findUnique.mockResolvedValue({ id: "b1", tournamentId: "t1", data: BACKUP });
});

describe.each(ROUTES)("%s", (_label, restore) => {
  test("stores the current state (BEFORE_RESTORE) before anything is replaced", async () => {
    const res = await restore();
    expect(res.status).toBe(200);
    expect(createRestoreSafetyBackup).toHaveBeenCalledWith("t1");
    expect(vi.mocked(createRestoreSafetyBackup).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(restoreTournamentFromBackup).mock.invocationCallOrder[0],
    );
    // Not the auto-backup, which the tournament's autoBackup switch can skip.
    expect(createAutoBackup).not.toHaveBeenCalled();
  });

  test("a snapshot that cannot be written refuses the restore", async () => {
    vi.mocked(createRestoreSafetyBackup).mockRejectedValueOnce(new Error("disk full"));
    const res = await restore();
    expect(res.status).toBe(500);
    expect(restoreTournamentFromBackup).not.toHaveBeenCalled();
  });
});
