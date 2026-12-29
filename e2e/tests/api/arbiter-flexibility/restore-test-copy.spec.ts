import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { testCopyWithRounds } from "../../../helpers/test-copy";

/**
 * A test copy's backup never restores over a real tournament (final review
 * finding 16, docs/plans/arbiter-flexibility.md): both restore routes answer
 * the explained, never-overridable RESTORE_TEST_COPY_OVER_REAL — whatever the
 * request acknowledges — and the original is unchanged. Its workaround, the
 * backup import, creates a new tournament that is a test copy. A restore that
 * is allowed stores the state it replaces first (a BEFORE_RESTORE backup).
 */
test.describe("restore: a test copy's backup over the original", () => {
  test("refused on both routes, the original unchanged; the import makes a test copy", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, generatePlayers(6));
    await driver.generateRound(t.id);

    const copyId = await testCopyWithRounds(driver, t.id);
    const copyBackup = await driver.exportBackup(copyId);
    expect(copyBackup.tournament).toMatchObject({ isTestCopy: true });

    const before = await driver.exportBackup(t.id);
    const backupsBefore = await driver.rawRequest("GET", `/api/tournaments/${t.id}/backups`);

    for (const [query, extra] of [
      ["", {}],
      ["?ack=RESTORE_TEST_COPY_OVER_REAL&force=1", { acknowledge: ["RESTORE_TEST_COPY_OVER_REAL"], breakGlass: true }],
    ] as const) {
      const res = await driver.rawRequest("POST", `/api/tournaments/${t.id}/restore${query}`, { ...copyBackup, ...extra });
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body).toMatchObject({
        code: "RESTORE_TEST_COPY_OVER_REAL",
        block: {
          code: "RESTORE_TEST_COPY_OVER_REAL",
          overridable: false,
          ack: null,
          workarounds: [expect.objectContaining({ id: "importAsNewTournament", kind: "action" })],
        },
      });
    }

    const after = await driver.exportBackup(t.id);
    for (const b of [before, after]) delete (b as Record<string, unknown>).exportedAt;
    expect(after).toEqual(before);
    const backupsAfter = await driver.rawRequest("GET", `/api/tournaments/${t.id}/backups`);
    expect(backupsAfter.body).toEqual(backupsBefore.body);

    // The workaround: the same backup imported as a new tournament — a test copy.
    const imported = await driver.rawRequest("POST", "/api/tournaments/import", copyBackup);
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    const importedId = (imported.body as { id: string }).id;
    const importedRow = await driver.rawRequest("GET", `/api/tournaments/${importedId}`);
    expect(importedRow.body).toMatchObject({ isTestCopy: true, visibility: "DRAFT" });
  });

  test("an allowed restore stores the state it replaces first", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swiss().withRounds(4).build());
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const backup = await driver.exportBackup(t.id);
    await driver.addPlayersBulk(t.id, generatePlayers(1));

    const res = await driver.rawRequest("POST", `/api/tournaments/${t.id}/restore`, backup);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await driver.getPlayers(t.id)).toHaveLength(4);

    const backups = await driver.rawRequest("GET", `/api/tournaments/${t.id}/backups`);
    const snapshot = (backups.body as Array<{ id: string; trigger: string }>).find((b) => b.trigger === "BEFORE_RESTORE");
    expect(snapshot).toBeDefined();
    // Undo: restoring the snapshot brings the fifth player back.
    const undo = await driver.rawRequest("POST", `/api/tournaments/${t.id}/backups/${snapshot!.id}`);
    expect(undo.status, JSON.stringify(undo.body)).toBe(200);
    expect(await driver.getPlayers(t.id)).toHaveLength(5);
  });
});
