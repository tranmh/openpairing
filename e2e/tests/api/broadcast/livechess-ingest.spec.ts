import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

const PGN = ['[Board "1"]', '[Result "*"]', "", "1. e4 e5 2. Nf3 *", ""].join("\n");

test.describe("Broadcast LiveChess relay ingest", () => {
  // Serial within the file: the first test absorbs the turbopack cold-compile
  // of the broadcast routes so the rest (and parallel sibling specs) run warm.
  test.describe.configure({ mode: "serial" });
  test("token auth: 200 with valid token, 401 without/with bad token", async ({
    driver,
    playwright,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);
    const ingestUrl = `/api/tournaments/${tournament.id}/broadcast/ingest`;

    // Create a LIVECHESS source — the plaintext ingest token is returned once.
    const created = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/broadcast/sources`, {
      kind: "LIVECHESS",
      url: "192.168.1.50:1982",
    });
    expect(created.status).toBe(201);
    const token = (created.body as { ingestToken: string }).ingestToken;
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(20);

    // The hash is never echoed back by the list endpoint.
    const list = await driver.rawRequest("GET", `/api/tournaments/${tournament.id}/broadcast/sources`);
    expect(JSON.stringify(list.body)).not.toContain(token);
    expect(JSON.stringify(list.body)).not.toContain("ingestToken");

    // Relay calls are anonymous (server-to-server) — only the token authorizes.
    const relay = await playwright.request.newContext({ baseURL: BASE_URL });

    // No token → 401.
    const noToken = await relay.post(ingestUrl, { data: { pgn: PGN } });
    expect(noToken.status()).toBe(401);

    // Bad token → 401.
    const badToken = await relay.post(ingestUrl, {
      data: { pgn: PGN },
      headers: { Authorization: "Bearer not-a-real-token" },
    });
    expect(badToken.status()).toBe(401);

    // Valid token but the source is PAUSED (default) → 409 honours the pause.
    const paused = await relay.post(ingestUrl, {
      data: { pgn: PGN },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(paused.status()).toBe(409);

    // Activate the source, then a valid token ingests.
    const sources = (await driver.rawRequest("GET", `/api/tournaments/${tournament.id}/broadcast/sources`))
      .body as Array<{ id: string; kind: string }>;
    const sourceId = sources.find((s) => s.kind === "LIVECHESS")!.id;
    await driver.rawRequest("PATCH", `/api/tournaments/${tournament.id}/broadcast/sources/${sourceId}`, {
      status: "ACTIVE",
    });

    const ok = await relay.post(ingestUrl, {
      data: { pgn: PGN },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(ok.status()).toBe(200);
    const summary = await ok.json();
    expect(summary.parsedGames).toBe(1);
    expect(summary.created).toBe(1);

    // X-Ingest-Token header is also accepted.
    const viaHeader = await relay.post(ingestUrl, {
      data: { pgn: PGN },
      headers: { "X-Ingest-Token": token },
    });
    expect(viaHeader.status()).toBe(200);

    // The ingested game shows up for the owner.
    const games = (await driver.rawRequest("GET", `/api/tournaments/${tournament.id}/broadcast/games`))
      .body as unknown[];
    expect(games.length).toBe(1);

    await relay.dispose();
  });

  test("takeback: LIVECHESS ingest accepts a shorter movetext and overwrites", async ({
    driver,
    playwright,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);
    const base = `/api/tournaments/${tournament.id}/broadcast`;

    const created = await driver.rawRequest("POST", `${base}/sources`, {
      kind: "LIVECHESS",
      url: "192.168.1.50:1982",
    });
    const token = (created.body as { ingestToken: string }).ingestToken;
    const sourceId = ((await driver.rawRequest("GET", `${base}/sources`)).body as Array<{ id: string }>)[0].id;
    await driver.rawRequest("PATCH", `${base}/sources/${sourceId}`, { status: "ACTIVE" });

    const relay = await playwright.request.newContext({ baseURL: BASE_URL });
    const post = (pgn: string) =>
      relay.post(`${base}/ingest`, { data: { pgn }, headers: { Authorization: `Bearer ${token}` } });

    // 4-move game, then a takeback to 2 moves on the same board.
    const four = await post('[Board "1"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 *\n');
    expect(four.status()).toBe(200);
    let games = (await driver.rawRequest("GET", `${base}/games`)).body as Array<{ moveCount: number }>;
    expect(games[0].moveCount).toBe(4);

    const two = await post('[Board "1"]\n[Result "*"]\n\n1. e4 e5 *\n');
    expect(two.status()).toBe(200);
    expect((await two.json()).updated).toBe(1); // shrink applied (LIVECHESS)
    games = (await driver.rawRequest("GET", `${base}/games`)).body as Array<{ moveCount: number }>;
    expect(games[0].moveCount).toBe(2);

    await relay.dispose();
  });

  test("validation: empty pgn → 400", async ({ driver, playwright }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const created = await driver.rawRequest("POST", `/api/tournaments/${tournament.id}/broadcast/sources`, {
      kind: "LIVECHESS",
      url: "host:1982",
    });
    const token = (created.body as { ingestToken: string }).ingestToken;
    const sourceId = ((await driver.rawRequest("GET", `/api/tournaments/${tournament.id}/broadcast/sources`)).body as Array<{ id: string }>)[0].id;
    await driver.rawRequest("PATCH", `/api/tournaments/${tournament.id}/broadcast/sources/${sourceId}`, {
      status: "ACTIVE",
    });

    const relay = await playwright.request.newContext({ baseURL: BASE_URL });
    const res = await relay.post(`/api/tournaments/${tournament.id}/broadcast/ingest`, {
      data: { pgn: "" },
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status()).toBe(400);
    await relay.dispose();
  });
});
