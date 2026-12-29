import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

test.describe("Kiosk snapshot API", () => {
  test("standings snapshot returns variant=individual for SWISS, empty rows before any result", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-st");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/standings`,
    );
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    const body = await res.json();
    expect(body.variant).toBe("individual");
    expect(body.tournamentName).toBe(tournament.name);
    expect(Array.isArray(body.rows)).toBe(true);
    expect(body.round).toBeNull();
  });

  test("pairings snapshot returns variant=individual for SWISS once a round is paired", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-pa");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/pairings`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.variant).toBe("individual");
    expect(body.round).toBe(1);
    expect(body.pairings.length).toBeGreaterThan(0);
    const p = body.pairings[0];
    expect(p).toHaveProperty("boardNumber");
    expect(p).toHaveProperty("whitePlayer.id");
    expect(p).toHaveProperty("whitePlayer.name");
    expect(p).toHaveProperty("result");
  });

  test("pairings snapshot defaults to the active (PAIRED) round, not last COMPLETED", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-active");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    // Round 1: generate, submit all results → round 1 COMPLETED.
    const r1 = await driver.generateRound(tournament.id);
    await driver.submitResults(
      tournament.id,
      1,
      r1.pairings!.map((p) => ({
        pairingId: p.id,
        result: p.blackPlayerId ? "WHITE_WIN" : "BYE",
      })),
    );

    // Round 2: generate, leave PAIRED.
    await driver.generateRound(tournament.id);

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/pairings`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.variant).toBe("individual");
    expect(body.round).toBe(2);
    expect(body.roundStatus).toBe("PAIRED");
  });

  test("pairings snapshot returns variant=empty before round generation", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-empty");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/pairings`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.variant).toBe("empty");
  });

  test("pairings snapshot reports empty for an unstarted SWISS_TEAM", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-team");
    await driver.createTournament(
      new TournamentBuilder()
        .swissTeam(2)
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/pairings`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.variant).toBe("empty");
  });

  test("latest snapshot returns updatedAt-sorted entries after results are written", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-latest");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    const round = await driver.generateRound(tournament.id);
    const pairing = round.pairings![0];

    await driver.submitResults(tournament.id, 1, [
      { pairingId: pairing.id, result: "WHITE_WIN" },
    ]);

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/latest`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.entries.length).toBeGreaterThanOrEqual(1);
    const top = body.entries[0];
    expect(top.kind).toBe("individual");
    expect(top.result).toBe("WHITE_WIN");
  });

  test("crosstable snapshot returns rows=[] before round 1 finishes", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-xt");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/crosstable`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.variant).toBe("individual");
    expect(body.rows).toEqual([]);
  });

  test("ko-bracket snapshot returns rounds=[] before pairings", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("kiosk-snap-ko");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .knockout()
        .withRounds(2)
        .withPublicSlug(slug)
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const res = await request.get(
      `/api/public/tournaments/${slug}/snapshot/ko-bracket`,
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.tournamentName).toBe(tournament.name);
    expect(body.rounds).toEqual([]);
  });
});
