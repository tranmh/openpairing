/**
 * A restore is always undoable (final review finding 16): before a backup
 * replaces every row of a tournament, the current state is stored as a
 * BEFORE_RESTORE backup — whatever the tournament's `autoBackup` setting says
 * (that setting governs the routine snapshots before pairings and result
 * overrides; a restore replaces everything at once). A snapshot that cannot be
 * written refuses the restore instead of being swallowed like an auto-backup.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    tournamentBackup: { create: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  systemActor: vi.fn((name: string) => ({ kind: "SYSTEM", name })),
}));

import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { createRestoreSafetyBackup } from "../backup";

/** The row `buildBackupJson` reads: a tournament that switched auto-backups off. */
const tournamentRow = {
  name: "Spring Open",
  type: "SWISS",
  status: "IN_PROGRESS",
  rounds: 5,
  ratedFide: false,
  ratedNational: false,
  pointsForBye: 1,
  timeControlType: "STANDARD",
  boardCount: 1,
  autoBackup: false,
  players: [],
  teams: [],
  roundsList: [],
  tiebreakConfigs: [],
  categoryConfigs: [],
  roundSchedules: [],
  reportLayouts: [],
  forbiddenPairs: [],
  prizeConfigs: [],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createRestoreSafetyBackup", () => {
  test("stores the current state as BEFORE_RESTORE even with auto-backups switched off", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournamentRow as never);
    vi.mocked(db.tournamentBackup.create).mockResolvedValue({ id: "bk1" } as never);

    const id = await createRestoreSafetyBackup("t1");

    expect(id).toBe("bk1");
    const args = vi.mocked(db.tournamentBackup.create).mock.calls[0][0] as {
      data: { tournamentId: string; trigger: string; data: { tournament: { name: string } } };
    };
    expect(args.data.tournamentId).toBe("t1");
    expect(args.data.trigger).toBe("BEFORE_RESTORE");
    expect(args.data.data.tournament.name).toBe("Spring Open");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SYSTEM_AUTO_BACKUP", meta: expect.objectContaining({ trigger: "BEFORE_RESTORE" }) }),
    );
  });

  test("a snapshot that cannot be written throws (the restore must not go on)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournamentRow as never);
    vi.mocked(db.tournamentBackup.create).mockRejectedValue(new Error("disk full"));
    await expect(createRestoreSafetyBackup("t1")).rejects.toThrow();
  });

  test("a tournament that is gone throws", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    await expect(createRestoreSafetyBackup("t1")).rejects.toThrow();
    expect(db.tournamentBackup.create).not.toHaveBeenCalled();
  });

  test("a failed audit row does not refuse the restore (the snapshot exists)", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournamentRow as never);
    vi.mocked(db.tournamentBackup.create).mockResolvedValue({ id: "bk2" } as never);
    vi.mocked(logAudit).mockRejectedValueOnce(new Error("audit down"));
    await expect(createRestoreSafetyBackup("t1")).resolves.toBe("bk2");
  });
});
