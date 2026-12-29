import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

/**
 * Setup A — locked-after-round-1 guards.
 *
 * Some tournament fields are mid-tournament-unsafe and the API rejects
 * mutations once any Round exists. Today the only documented lock is for
 * KNOCKOUT / KNOCKOUT_TEAM bracket-shape fields (koBracketFormat,
 * koSeedingMethod, koGamesPerMatch — see src/app/api/tournaments/[id]/route.ts
 * around line 177).
 *
 * Tiebreak policy + per-stage time controls explicitly stay editable.
 */

test.describe("Arbiter setup — locked fields after round 1", () => {
  test("KNOCKOUT bracket-shape fields are editable before any round exists", async ({
    driver,
  }) => {
    const created = await driver.createTournament(
      new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(3)
        .build(),
    );

    // Editing all three shape fields pre-round-generation succeeds.
    // The PUT route only returns AUDIT_TOURNAMENT_FIELDS, so re-fetch via
    // GET to read koBracketFormat/koSeedingMethod/koGamesPerMatch.
    await driver.updateTournament(created.id, {
      koBracketFormat: "DOUBLE_ELIMINATION",
      koSeedingMethod: "MANUAL",
      koGamesPerMatch: 2,
    });
    const fetched = await driver.getTournament(created.id);
    expect(fetched.koBracketFormat).toBe("DOUBLE_ELIMINATION");
    expect(fetched.koSeedingMethod).toBe("MANUAL");
    expect(fetched.koGamesPerMatch).toBe(2);
  });

  test("KNOCKOUT bracket-shape changes are rejected after round 1 (409)", async ({
    driver,
  }) => {
    const created = await driver.createTournament(
      new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(3)
        .build(),
    );

    // Need 4 players for a clean 4→2→1 KO bracket.
    await driver.addPlayersBulk(created.id, generatePlayers(4));
    await driver.generateRound(created.id);

    // Each shape field is locked individually once round 1 exists.
    const tryEdit = async (
      field: string,
      value: unknown,
    ): Promise<{ status: number; body: unknown }> => {
      // Use rawRequest because updateTournament throws on non-2xx; we want
      // to inspect the 409 directly. The PUT route requires the full schema,
      // so build the merge body the same way updateTournament does.
      const current = await driver.getTournament(created.id);
      const merged: Record<string, unknown> = {
        ...current,
        [field]: value,
      };
      for (const k of Object.keys(merged)) {
        if (merged[k] === null) delete merged[k];
      }
      return driver.rawRequest("PUT", `/api/tournaments/${created.id}`, merged);
    };

    const bracketRes = await tryEdit("koBracketFormat", "DOUBLE_ELIMINATION");
    expect(bracketRes.status).toBe(409);

    const seedRes = await tryEdit("koSeedingMethod", "MANUAL");
    expect(seedRes.status).toBe(409);

    const gamesRes = await tryEdit("koGamesPerMatch", 3);
    expect(gamesRes.status).toBe(409);
  });

  test("KNOCKOUT tiebreak policy stays editable after round 1", async ({
    driver,
  }) => {
    const created = await driver.createTournament(
      new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(3)
        .build(),
    );
    await driver.addPlayersBulk(created.id, generatePlayers(4));
    await driver.generateRound(created.id);

    // Tiebreak policy is intentionally NOT locked after round 1 (only
    // affects later tiebreak rounds that haven't been generated yet).
    // Re-fetch because PUT only returns audit fields.
    await driver.updateTournament(created.id, {
      koTiebreakPolicy: "FIDE_FULL",
    });
    const fetched = await driver.getTournament(created.id);
    expect(fetched.koTiebreakPolicy).toBe("FIDE_FULL");
  });
});
