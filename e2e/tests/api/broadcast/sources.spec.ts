import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

/**
 * Cookie header for multipart uploads — same shape-papering helper as
 * tests/api/tournament-description.spec.ts (API driver keeps cookies in
 * headers().cookie, UI driver on the browser context).
 */
async function getCookieHeader(driver: unknown): Promise<string> {
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") {
    return await maybeUi.cookieHeader();
  }
  const maybeApi = driver as { headers: () => Record<string, string> };
  return maybeApi.headers().cookie ?? "";
}

interface GameDto {
  id: string;
  status: string;
  venueBoard: number | null;
  pairingId: string | null;
  resultTag: string | null;
}

test.describe("Broadcast sources API", () => {
  // Serial within the file: the first test absorbs the turbopack cold-compile
  // of the broadcast routes so the rest (and parallel sibling specs) run warm.
  test.describe.configure({ mode: "serial" });
  test("source CRUD: create, list, pause/resume, delete", async ({ driver }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const base = `/api/tournaments/${tournament.id}/broadcast`;

    const created = await driver.rawRequest("POST", `${base}/sources`, {
      kind: "PGN_URL",
      url: "http://192.168.1.50:8080/games.pgn",
      pollSeconds: 15,
      suggestResults: false,
    });
    expect(created.status).toBe(201);
    const source = created.body as Record<string, unknown>;
    expect(source.kind).toBe("PGN_URL");
    expect(source.status).toBe("PAUSED");
    expect(source).not.toHaveProperty("ingestToken");

    const list = await driver.rawRequest("GET", `${base}/sources`);
    expect(list.status).toBe(200);
    expect((list.body as { id: string }[]).map((s) => s.id)).toContain(source.id);

    const resumed = await driver.rawRequest("PATCH", `${base}/sources/${source.id}`, {
      status: "ACTIVE",
    });
    expect(resumed.status).toBe(200);
    expect((resumed.body as { status: string }).status).toBe("ACTIVE");

    const paused = await driver.rawRequest("PATCH", `${base}/sources/${source.id}`, {
      status: "PAUSED",
      pollSeconds: 30,
    });
    expect(paused.status).toBe(200);
    expect(paused.body as object).toMatchObject({ status: "PAUSED", pollSeconds: 30 });

    const deleted = await driver.rawRequest("DELETE", `${base}/sources/${source.id}`);
    expect(deleted.status).toBe(200);
    const after = await driver.rawRequest("GET", `${base}/sources`);
    expect((after.body as { id: string }[]).map((s) => s.id)).not.toContain(source.id);
  });

  test("validation: PGN_URL without url → 400 with details", async ({ driver }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const res = await driver.rawRequest(
      "POST",
      `/api/tournaments/${tournament.id}/broadcast/sources`,
      { kind: "PGN_URL" },
    );
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty("error");
    expect(res.body).toHaveProperty("details");
  });

  test("anonymous → 401, non-owner ARBITER → 403", async ({
    driver,
    arbiterFactory,
    playwright,
  }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const url = `/api/tournaments/${tournament.id}/broadcast/sources`;
    const payload = { kind: "PGN_URL", url: "https://example.com/g.pgn" };

    const anonymous = await playwright.request.newContext({ baseURL: BASE_URL });
    expect((await anonymous.post(url, { data: payload })).status()).toBe(401);
    expect((await anonymous.get(url)).status()).toBe(401);
    await anonymous.dispose();

    const other = await arbiterFactory();
    const otherPost = await other.driver.rawRequest("POST", url, payload);
    expect(otherPost.status).toBe(403);
    const otherGet = await other.driver.rawRequest("GET", url);
    expect(otherGet.status).toBe(403);
  });

  test("upload → ingest → games list → manual match round-trip", async ({ driver, request }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);
    const base = `/api/tournaments/${tournament.id}/broadcast`;

    // Board tags match our board numbers; no name tags → no conflicts.
    const pgn = [
      '[Board "1"]',
      '[Result "*"]',
      "",
      "1. e4 e5 2. Nf3 *",
      "",
      '[Board "2"]',
      '[Result "1-0"]',
      "",
      "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0",
      "",
      '[Board "99"]',
      '[Result "*"]',
      "",
      "1. d4 *",
      "",
    ].join("\n");

    const cookie = await getCookieHeader(driver);
    const uploadPgn = (text: string) =>
      request.post(`${base}/upload`, {
        multipart: { file: { name: "games.pgn", mimeType: "text/plain", buffer: Buffer.from(text) } },
        headers: cookie ? { cookie } : {},
      });

    const upload = await uploadPgn(pgn);
    expect(upload.status()).toBe(200);
    const summary = (await upload.json()) as Record<string, number>;
    expect(summary.parsedGames).toBe(3);
    expect(summary.created).toBe(3);
    expect(summary.unmatched).toBe(1); // board 99 has no pairing

    const games = (await driver.rawRequest("GET", `${base}/games`)).body as GameDto[];
    expect(games).toHaveLength(3);
    const live = games.find((g) => g.venueBoard === 1)!;
    const finished = games.find((g) => g.venueBoard === 2)!;
    const unmatched = games.find((g) => g.venueBoard === 99)!;
    expect(live.status).toBe("LIVE");
    expect(live.pairingId).toBeTruthy();
    expect(finished.status).toBe("FINISHED");
    expect(finished.resultTag).toBe("1-0");
    expect(unmatched.status).toBe("UNMATCHED");
    expect(unmatched.pairingId).toBeNull();

    // Manual match: both round-1 pairings are taken, so first clear board 1's
    // link, then claim its pairing for the unmatched game.
    // (The match route is warmed in e2e/global-setup.ts to avoid the
    //  turbopack cold-compile 404 under the parallel broadcast specs.)
    const cleared = await driver.rawRequest("POST", `${base}/games/${live.id}/match`, {
      pairingId: null,
      boardPairingId: null,
    });
    expect(cleared.status).toBe(200);
    expect((cleared.body as { status: string }).status).toBe("UNMATCHED");

    const match = await driver.rawRequest("POST", `${base}/games/${unmatched.id}/match`, {
      pairingId: live.pairingId,
      boardPairingId: null,
    });
    expect(match.status).toBe(200);
    expect(match.body as object).toMatchObject({ pairingId: live.pairingId, status: "LIVE" });

    // Linking a second game to the same pairing must 409.
    const conflict = await driver.rawRequest("POST", `${base}/games/${finished.id}/match`, {
      pairingId: live.pairingId,
      boardPairingId: null,
    });
    expect(conflict.status).toBe(409);

    // Re-upload replaces: dropping board 99 from the file removes its row.
    const reupload = await uploadPgn(pgn.split('[Board "99"]')[0]);
    expect(reupload.status()).toBe(200);
    const gamesAfter = (await driver.rawRequest("GET", `${base}/games`)).body as GameDto[];
    expect(gamesAfter.map((g) => g.venueBoard).sort()).toEqual([1, 2]);
  });

  test("oversize upload → 413, empty upload → 400", async ({ driver, request }) => {
    const tournament = await driver.createTournament(new TournamentBuilder().swiss().build());
    const base = `/api/tournaments/${tournament.id}/broadcast`;
    const cookie = await getCookieHeader(driver);
    const uploadPgn = (text: string) =>
      request.post(`${base}/upload`, {
        multipart: { file: { name: "games.pgn", mimeType: "text/plain", buffer: Buffer.from(text) } },
        headers: cookie ? { cookie } : {},
      });

    const empty = await uploadPgn("  ");
    expect(empty.status()).toBe(400);

    const oversize = await uploadPgn("*".repeat(2 * 1024 * 1024 + 1));
    expect(oversize.status()).toBe(413);
  });
});
