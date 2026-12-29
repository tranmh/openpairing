import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { getUserIdByEmail } from "../../../helpers/db-admin";

/**
 * Lifecycle G — copy-tournament + delete-tournament.
 *
 * - Copy preserves the source's type-specific config (KO bracket,
 *   board count, tiebreak policy).
 * - Delete works for the owner; FULL collaborator gets 403; admin
 *   override is a separate concern (would need DB role flip — skipped).
 */

test.describe("Lifecycle — copy tournament", () => {
  test("copy preserves KO config (bracket, games per match, tiebreak)", async ({
    driver,
  }) => {
    const source = await driver.createTournament(
      new TournamentBuilder()
        .knockout({
          bracketFormat: "DOUBLE_ELIMINATION",
          seedingMethod: "MANUAL",
          gamesPerMatch: 2,
        })
        .withRounds(3)
        .build(),
    );
    // Tiebreak policy is a recently-fixed copy field too.
    await driver.updateTournament(source.id, {
      koTiebreakPolicy: "FIDE_FULL",
    });

    const { id: copyId } = await driver.copyTournament(source.id);
    expect(copyId).toBeTruthy();
    expect(copyId).not.toBe(source.id);

    const copied = await driver.getTournament(copyId);
    expect(copied.type).toBe("KNOCKOUT");
    expect(copied.koBracketFormat).toBe("DOUBLE_ELIMINATION");
    expect(copied.koSeedingMethod).toBe("MANUAL");
    expect(copied.koGamesPerMatch).toBe(2);
    expect(copied.koTiebreakPolicy).toBe("FIDE_FULL");

    // Copies are fresh tournaments — should be SETUP, no rounds yet.
    expect(copied.status).toBe("SETUP");
  });

  test("copy preserves SWISS_TEAM boardCount", async ({ driver }) => {
    const source = await driver.createTournament(
      new TournamentBuilder().swissTeam(6).withRounds(5).build(),
    );
    const { id } = await driver.copyTournament(source.id);
    const copied = await driver.getTournament(id);
    expect(copied.type).toBe("SWISS_TEAM");
    expect(copied.boardCount).toBe(6);
  });
});

test.describe("Lifecycle — delete tournament", () => {
  test("owner can delete with confirmSlug", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );

    await driver.deleteTournament(t.id);

    const after = await driver.rawRequest(
      "GET",
      `/api/tournaments/${t.id}`,
    );
    expect(after.status).toBe(404);
  });

  test("delete without confirmSlug returns 400", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const res = await driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}`,
    );
    expect(res.status).toBe(400);
  });

  test("FULL collaborator cannot delete (owner-only)", async ({
    driver,
    arbiterFactory,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    const second = await arbiterFactory();
    const userId = await getUserIdByEmail(second.email);
    await driver.rawRequest(
      "POST",
      `/api/tournaments/${t.id}/collaborators`,
      { userId, permission: "FULL" },
    );

    const fetched = await driver.getTournament(t.id);
    const slug = fetched.publicSlug as string;
    const res = await second.driver.rawRequest(
      "DELETE",
      `/api/tournaments/${t.id}?confirmSlug=${encodeURIComponent(slug)}`,
    );
    expect(res.status).toBe(403);

    // Tournament still there
    const stillThere = await driver.getTournament(t.id);
    expect(stillThere.id).toBe(t.id);
  });
});

test.describe("Lifecycle — public view", () => {
  test("published tournament shows up in /api/public/tournaments listing", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    // Public tournament JSON endpoints are server-rendered (no
    // /api/public/tournaments/[slugOrId]/route.ts). The catalogue
    // endpoint /api/public/tournaments lists all tournaments and is
    // the closest "is this discoverable by slug" smoke test. Default
    // sort is date_desc; we filter by name to ensure we find the row
    // even if pagination would otherwise drop it.
    const res = await driver.rawRequest(
      "GET",
      `/api/public/tournaments?q=${encodeURIComponent(t.name as string)}`,
    );
    expect(res.status).toBe(200);
    const body = res.body as { items: Array<{ id: string }> };
    expect(body.items).toBeDefined();
    expect(body.items.some((row) => row.id === t.id)).toBe(true);
  });
});

test.describe("Lifecycle — backup + restore", () => {
  test("backup → restore round-trip preserves players and rounds", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(2).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    const r1 = await driver.generateRound(t.id);
    await driver.submitResults(
      t.id,
      1,
      r1.pairings!
        .filter((p) => p.blackPlayerId)
        .map((p) => ({ pairingId: p.id, result: "WHITE_WIN" })),
    );

    const backup = await driver.exportBackup(t.id);
    expect(backup.version).toBe("1.1");

    // Reset publicSlug on the backup so import doesn't collide.
    backup.publicSlug = `backup-restore-${Date.now()}`;
    backup.name = `${t.name}-restored`;

    const restored = await driver.importBackup(backup);
    const restoredTournament = await driver.getTournament(restored.id);

    const restoredPlayers = await driver.getPlayers(restored.id);
    expect(restoredPlayers).toHaveLength(4);
    expect((restoredTournament.roundsList as unknown[]).length).toBe(1);
  });
});
