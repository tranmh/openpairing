import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const CLASSICAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

test.describe("Chess960", () => {
  test("ROUND mode: pairing a round draws an SP, FEN override normalizes to #518", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withChess960("ROUND").build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const round = (await driver.getRound(tournament.id, 1)) as { chess960Sp?: number };
    expect(round.chess960Sp).toBeGreaterThanOrEqual(0);
    expect(round.chess960Sp).toBeLessThanOrEqual(959);

    // Override by FEN — must be normalized to its Scharnagl number
    const res = await request.put(
      `/api/tournaments/${tournament.id}/rounds/1/starting-position`,
      { data: { fen: CLASSICAL_FEN } },
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.sp).toBe(518);
    expect(body.fen).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1");

    const after = (await driver.getRound(tournament.id, 1)) as { chess960Sp?: number };
    expect(after.chess960Sp).toBe(518);

    // Redraw produces a fresh in-range SP
    const redraw = await request.put(
      `/api/tournaments/${tournament.id}/rounds/1/starting-position`,
      { data: { redraw: true } },
    );
    expect(redraw.status()).toBe(200);
    const redrawn = await redraw.json();
    expect(redrawn.sp).toBeGreaterThanOrEqual(0);
    expect(redrawn.sp).toBeLessThanOrEqual(959);
  });

  test("rejects an illegal FEN with chess960InvalidFen semantics", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withChess960("ROUND").build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const res = await request.put(
      `/api/tournaments/${tournament.id}/rounds/1/starting-position`,
      // king outside the rooks — structurally a FEN, not a legal 960 start
      { data: { fen: "krnbqnbr/pppppppp/8/8/8/8/PPPPPPPP/KRNBQNBR w - - 0 1" } },
    );
    expect(res.status()).toBe(400);
  });

  test("override on a classical tournament is rejected", async ({ driver, request }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const res = await request.put(
      `/api/tournaments/${tournament.id}/rounds/1/starting-position`,
      { data: { sp: 518 } },
    );
    expect(res.status()).toBe(400);
  });

  test("GAME mode: every non-bye pairing gets its own SP", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withChess960("GAME").build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(5)); // odd → one bye
    await driver.generateRound(tournament.id);

    const round = (await driver.getRound(tournament.id, 1)) as unknown as {
      chess960Sp?: number | null;
      pairings: Array<{ blackPlayerId: string | null; chess960Sp: number | null }>;
    };
    expect(round.chess960Sp ?? null).toBeNull();
    for (const p of round.pairings) {
      if (p.blackPlayerId === null) {
        expect(p.chess960Sp).toBeNull();
      } else {
        expect(p.chess960Sp).toBeGreaterThanOrEqual(0);
        expect(p.chess960Sp).toBeLessThanOrEqual(959);
      }
    }
  });

  test("TOURNAMENT mode: preset SP survives round generation", async ({ driver }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withChess960("TOURNAMENT", 314).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const refreshed = (await driver.getTournament(tournament.id)) as unknown as {
      chess960Sp?: number;
    };
    expect(refreshed.chess960Sp).toBe(314);
  });

  test("variant and mode are locked once rounds exist", async ({ driver, request }) => {
    const config = new TournamentBuilder().swiss().withChess960("ROUND").build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const res = await request.put(`/api/tournaments/${tournament.id}`, {
      data: { ...config, chess960Mode: "GAME" },
    });
    expect(res.status()).toBe(409);

    // The same payload with the original mode still saves fine.
    const ok = await request.put(`/api/tournaments/${tournament.id}`, {
      data: config,
    });
    expect(ok.status()).toBe(200);
  });

  test("kiosk pairings snapshot carries the resolved position", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("c960-kiosk");
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug(slug)
        .withChess960("ROUND")
        .build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const res = await request.get(`/api/public/tournaments/${slug}/snapshot/pairings`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.chess960).toBeTruthy();
    expect(body.chess960.mode).toBe("ROUND");
    expect(body.chess960.sp).toBeGreaterThanOrEqual(0);
    expect(body.chess960.sp).toBeLessThanOrEqual(959);
  });
});
