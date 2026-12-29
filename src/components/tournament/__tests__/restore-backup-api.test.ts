/**
 * The two restore UIs (restore from an uploaded file, restore a stored backup)
 * show an explained block in the BlockedActionDialog and perform its
 * workaround "import as a new tournament" (final review finding 16:
 * RESTORE_TEST_COPY_OVER_REAL). The requests are pinned here; the wiring of
 * the dialog by source scan (no jsdom, see restore-backup-dialog.test.ts).
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  importBackupAsNewTournament,
  restoreFromUpload,
  restoreStoredBackup,
} from "../restore-backup-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const BLOCK = {
  error: "A test copy's backup cannot be restored over a real tournament.",
  code: "RESTORE_TEST_COPY_OVER_REAL",
  block: {
    code: "RESTORE_TEST_COPY_OVER_REAL",
    reason: "…",
    consequence: null,
    overridable: false,
    ack: null,
    workarounds: [{ id: "importAsNewTournament", kind: "action", label: "Import as a new tournament" }],
  },
};

describe("restore requests", () => {
  it("an uploaded file is POSTed to …/restore; a block comes back with its body", async () => {
    const fetchImpl = vi.fn(async () => json(BLOCK, 409));
    const res = await restoreFromUpload("t1", { version: "1" }, [], fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/t1/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: "1" }),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.body.block?.code).toBe("RESTORE_TEST_COPY_OVER_REAL");
  });

  it("an accepted RESTORE_OTHER_TOURNAMENT is resent as the body's acknowledge (altbach-day FINDING-26)", async () => {
    const fetchImpl = vi.fn(async () => json({ success: true }));
    const res = await restoreFromUpload("t1", { version: "1.1" }, ["RESTORE_OTHER_TOURNAMENT"], fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/t1/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: "1.1", acknowledge: ["RESTORE_OTHER_TOURNAMENT"] }),
    });
    expect(res.ok).toBe(true);
  });

  it("a stored backup is POSTed to …/backups/[backupId]", async () => {
    const fetchImpl = vi.fn(async () => json({ success: true }));
    const res = await restoreStoredBackup("t1", "b1", fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/t1/backups/b1", { method: "POST" });
    expect(res.ok).toBe(true);
  });
});

describe("workaround: import as a new tournament", () => {
  it("an uploaded file is imported as it is", async () => {
    const fetchImpl = vi.fn(async () => json({ id: "new1" }, 201));
    const res = await importBackupAsNewTournament({ data: { version: "1" } }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/api/tournaments/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: "1" }),
    });
    expect(res.ok && res.data.id).toBe("new1");
  });

  it("a stored backup is downloaded first, then imported", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ version: "1", tournament: { isTestCopy: true } }))
      .mockResolvedValueOnce(json({ id: "new2" }, 201));
    const res = await importBackupAsNewTournament({ tournamentId: "t1", backupId: "b1" }, fetchImpl);
    expect(fetchImpl.mock.calls[0][0]).toBe("/api/tournaments/t1/backups/b1");
    expect(fetchImpl.mock.calls[1]).toEqual([
      "/api/tournaments/import",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: "1", tournament: { isTestCopy: true } }),
      },
    ]);
    expect(res.ok && res.data.id).toBe("new2");
  });

  it("a failed download is the answer (nothing imported)", async () => {
    const fetchImpl = vi.fn(async () => json({ error: "Not found" }, 404));
    const res = await importBackupAsNewTournament({ tournamentId: "t1", backupId: "b1" }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(res.ok).toBe(false);
  });
});

describe("both restore UIs show the block and offer the import", () => {
  const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf-8");

  it.each(["restore-backup-dialog.tsx", "backup-list.tsx"])("%s", (file) => {
    const src = read(file);
    expect(src).toContain("<BlockedActionDialog");
    expect(src).toContain("useBlockedAction()");
    expect(src).toMatch(/actionIds=\{\[?"importAsNewTournament"\]?|actionIds=\{RESTORE_ACTIONS\}/);
    expect(src).toContain("importBackupAsNewTournament(");
  });
});
