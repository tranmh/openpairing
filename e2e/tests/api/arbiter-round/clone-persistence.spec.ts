import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

/**
 * Arbiter feedback item 4 — "JaVaFo eingestellt und gespeichert, aber er
 * speichert es nicht wirklich" (fix commit 692d4787). `pairingEngine` used to
 * be missing from all three tournament-duplication surfaces — copy, split,
 * and the JSON backup export/import — because each hand-enumerated its own
 * field list and they drifted independently. All three now spread the same
 * `TOURNAMENT_CLONEABLE_FIELDS` / `cloneTournamentFields()` helper
 * (src/lib/tournament-cloneable-fields.ts).
 *
 * These specs exercise the real HTTP surfaces end-to-end (not just the
 * shared helper, which already has its own unit + drift test) and also
 * assert a SECOND cloneable field (`unratedHandling`) survives alongside
 * `pairingEngine` on every surface — a generic drift guard so the next
 * hand-written field list that silently drops some other column fails a
 * test here too, not just the pairingEngine-specific regression.
 */

// unratedHandling defaults to ESTIMATE_REQUIRED (src/lib/backup.ts) — picking
// a different enum member makes "did this survive?" unambiguous.
const DRIFT_GUARD_FIELD = "unratedHandling" as const;
const DRIFT_GUARD_VALUE = "SORT_TO_END" as const;

function javafoConfig(overrides: Record<string, unknown> = {}) {
  return {
    ...new TournamentBuilder().swiss().withRounds(3).withEngine("JAVAFO").build(),
    [DRIFT_GUARD_FIELD]: DRIFT_GUARD_VALUE,
    ...overrides,
  };
}

test.describe("Clone persistence — pairingEngine survives copy/split/backup", () => {
  test("copy preserves pairingEngine, the drift-guard field, and tiebreaks", async ({
    driver,
  }) => {
    const source = await driver.createTournament(javafoConfig());
    await driver.addPlayersBulk(source.id, generatePlayers(8));
    await driver.setTiebreaks(source.id, [
      { type: "POINTS", priority: 1 },
      { type: "BUCHHOLZ", priority: 2 },
    ]);

    const { id: copyId } = await driver.copyTournament(source.id);
    expect(copyId).toBeTruthy();
    expect(copyId).not.toBe(source.id);

    const copied = await driver.getTournament(copyId);
    expect(copied.pairingEngine).toBe("JAVAFO");
    expect(copied[DRIFT_GUARD_FIELD]).toBe(DRIFT_GUARD_VALUE);

    const copiedTiebreaks = await driver.getTiebreaks(copyId);
    expect(copiedTiebreaks.length).toBeGreaterThanOrEqual(2);
  });

  test("backup export -> import round-trip preserves pairingEngine", async ({
    driver,
  }) => {
    const source = await driver.createTournament(javafoConfig());
    await driver.addPlayersBulk(source.id, generatePlayers(8));

    // Tournament settings live under `backup.tournament` (buildBackupJson
    // spreads cloneTournamentFields() there, not at the top level).
    const backup = await driver.exportBackup(source.id);
    const exportedTournament = backup.tournament as Record<string, unknown>;
    // Sanity check the export side first — if this fails, the regression is
    // in buildBackupJson, not the restore path below.
    expect(exportedTournament.pairingEngine).toBe("JAVAFO");
    expect(exportedTournament[DRIFT_GUARD_FIELD]).toBe(DRIFT_GUARD_VALUE);

    const restored = await driver.importBackup(backup);
    expect(restored.id).toBeTruthy();
    expect(restored.id).not.toBe(source.id);

    const restoredTournament = await driver.getTournament(restored.id);
    expect(restoredTournament.pairingEngine).toBe("JAVAFO");
    expect(restoredTournament[DRIFT_GUARD_FIELD]).toBe(DRIFT_GUARD_VALUE);
  });

  test("split fans pairingEngine and the drift-guard field out to every resulting group", async ({
    driver,
  }) => {
    const source = await driver.createTournament(javafoConfig());
    // splitBy: "group" buckets players by their `group` column
    // (src/app/api/tournaments/[id]/split/route.ts); a split into a single
    // group is rejected with 400, so two distinct groups are required for a
    // minimal valid split.
    await driver.addPlayersBulk(
      source.id,
      generatePlayers(8, {
        groupSplit: ["A", "A", "A", "A", "B", "B", "B", "B"],
      }),
    );

    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${source.id}/split`,
      { splitBy: "group" },
    );
    expect(res.status).toBe(201);
    const { ids } = res.body as { ids: string[] };
    expect(ids.length).toBe(2);

    for (const id of ids) {
      const child = await driver.getTournament(id);
      expect(child.pairingEngine).toBe("JAVAFO");
      expect(child[DRIFT_GUARD_FIELD]).toBe(DRIFT_GUARD_VALUE);
    }
  });
});
