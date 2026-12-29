import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { alternatingResults } from "../../data/result-generators";
import { runTournament } from "../../helpers/tournament-runner";

test.describe("Backup & Restore", () => {
  test("export backup → import → verify identical state", async ({
    driver,
  }) => {
    // 1. Create and populate tournament
    const config = new TournamentBuilder().swiss().withRounds(3).build();
    const tournament = await driver.createTournament(config);

    await driver.addPlayersBulk(tournament.id, generatePlayers(8));
    await runTournament(driver, tournament.id, 2, alternatingResults);

    // 2. Export backup
    const backup = await driver.exportBackup(tournament.id);
    expect(backup.version).toBe("1.1");
    expect(backup.exportedAt).toBeTruthy();
    expect((backup.players as unknown[]).length).toBe(8);
    expect((backup.rounds as unknown[]).length).toBe(2);

    // 3. Import backup
    const imported = await driver.importBackup(backup);
    expect(imported.id).toBeTruthy();
    expect(imported.id).not.toBe(tournament.id);

    // 4. Verify imported tournament matches
    const importedTournament = await driver.getTournament(imported.id);
    expect(importedTournament.type).toBe(tournament.type);

    const importedPlayers = await driver.getPlayers(imported.id);
    expect(importedPlayers).toHaveLength(8);

    // Verify rounds exist
    const round1 = await driver.getRound(imported.id, 1);
    expect(round1.status).toBe("COMPLETED");
    const round2 = await driver.getRound(imported.id, 2);
    expect(round2.status).toBe("COMPLETED");
  });
});
