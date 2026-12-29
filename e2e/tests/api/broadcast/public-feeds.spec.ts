import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

async function getCookieHeader(driver: unknown): Promise<string> {
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") {
    return await maybeUi.cookieHeader();
  }
  const maybeApi = driver as { headers: () => Record<string, string> };
  return maybeApi.headers().cookie ?? "";
}

const PGN = [
  '[Board "1"]',
  '[Result "*"]',
  "",
  "1. e4 {[%clk 1:29:00]} e5 {[%clk 1:28:30]} *",
  "",
  '[Board "2"]',
  '[Result "1-0"]',
  "",
  "1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0",
  "",
].join("\n");

test.describe("Broadcast public feeds", () => {
  // Serial within the file: the first test absorbs the turbopack cold-compile
  // of the broadcast routes so the rest (and parallel sibling specs) run warm.
  test.describe.configure({ mode: "serial" });
  test("snapshot revision contract: stale rev → JSON, matching rev → 304", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("bc-snap");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const cookie = await getCookieHeader(driver);
    const upload = await request.post(`/api/tournaments/${tournament.id}/broadcast/upload`, {
      multipart: { file: { name: "g.pgn", mimeType: "text/plain", buffer: Buffer.from(PGN) } },
      headers: cookie ? { cookie } : {},
    });
    expect(upload.status()).toBe(200);

    // Anonymous snapshot (no rev) → fresh JSON with games + revision.
    const fresh = await request.get(`/api/public/tournaments/${slug}/broadcast/snapshot`);
    expect(fresh.status()).toBe(200);
    const snapshot = await fresh.json();
    expect(snapshot.games).toHaveLength(2);
    expect(typeof snapshot.revision).toBe("number");
    const live = snapshot.games.find((g: { venueBoard: number }) => g.venueBoard === 1);
    expect(live.status).toBe("LIVE");
    expect(live.whiteClockSec).toBe(1 * 3600 + 29 * 60);

    // Matching rev → 304.
    const cached = await request.get(
      `/api/public/tournaments/${slug}/broadcast/snapshot?rev=${snapshot.revision}`,
    );
    expect(cached.status()).toBe(304);

    // Stale rev → fresh JSON again.
    const stale = await request.get(
      `/api/public/tournaments/${slug}/broadcast/snapshot?rev=${snapshot.revision - 1}`,
    );
    expect(stale.status()).toBe(200);
  });

  test("games.pgn download: all rounds + ?round= filter, valid multi-game PGN", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("bc-pgn");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);

    const cookie = await getCookieHeader(driver);
    await request.post(`/api/tournaments/${tournament.id}/broadcast/upload`, {
      multipart: { file: { name: "g.pgn", mimeType: "text/plain", buffer: Buffer.from(PGN) } },
      headers: cookie ? { cookie } : {},
    });

    const all = await request.get(`/api/public/tournaments/${slug}/games.pgn`);
    expect(all.status()).toBe(200);
    expect(all.headers()["content-type"]).toContain("application/x-chess-pgn");
    const body = await all.text();
    expect(body.match(/\[Result "/g)).toHaveLength(2);
    expect(body).toContain("%clk");

    const round1 = await request.get(`/api/public/tournaments/${slug}/games.pgn?round=1`);
    expect((await round1.text()).match(/\[Result "/g)).toHaveLength(2);

    const round2 = await request.get(`/api/public/tournaments/${slug}/games.pgn?round=2`);
    expect((await round2.text()).trim()).toBe("");
  });

  test("result suggestions (opt-in) create PENDING submissions, never auto-apply", async ({
    driver,
    request,
  }) => {
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await driver.generateRound(tournament.id);
    const base = `/api/tournaments/${tournament.id}/broadcast`;
    const cookie = await getCookieHeader(driver);
    const uploadPgn = (text: string) =>
      request.post(`${base}/upload`, {
        multipart: { file: { name: "g.pgn", mimeType: "text/plain", buffer: Buffer.from(text) } },
        headers: cookie ? { cookie } : {},
      });

    // First upload with suggestions OFF (default) — no submissions.
    const first = await uploadPgn(PGN);
    expect((await first.json()).suggestedResults).toBe(0);
    const sourceId = (await first.json().catch(() => null))?.sourceId
      ?? ((await (await driver.rawRequest("GET", `${base}/sources`)).body) as { id: string }[])[0].id;

    // Opt in, then re-upload with a new finished game (board 1 now decided).
    const optIn = await driver.rawRequest("PATCH", `${base}/sources/${sourceId}`, {
      suggestResults: true,
    });
    expect(optIn.status).toBe(200);

    const finishedPgn = PGN.replace('[Board "1"]\n[Result "*"]', '[Board "1"]\n[Result "0-1"]').replace(
      "1. e4 {[%clk 1:29:00]} e5 {[%clk 1:28:30]} *",
      "1. e4 {[%clk 1:29:00]} e5 {[%clk 1:28:30]} 2. f4 Qh4+ 3. g3 Qxg3+ 0-1",
    );
    const second = await uploadPgn(finishedPgn);
    expect(second.status()).toBe(200);
    const summary = await second.json();
    expect(summary.suggestedResults).toBe(2); // boards 1 + 2, both decided now

    // The submissions sit PENDING in the existing queue; pairings stay NOT_PLAYED.
    const submissions = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}/result-submissions`,
    );
    expect(submissions.status).toBe(200);
    const list = submissions.body as Array<{
      status: string;
      submittedByEmail: string;
      claimedResult: string;
    }>;
    const fromBroadcast = list.filter((s) => s.submittedByEmail === "broadcast@anonymous.local");
    expect(fromBroadcast).toHaveLength(2);
    expect(fromBroadcast.every((s) => s.status === "PENDING")).toBe(true);

    const round = await driver.getRound(tournament.id, 1);
    const pairings = (round as { pairings: Array<{ result: string }> }).pairings;
    expect(pairings.every((p) => p.result === "NOT_PLAYED")).toBe(true);

    // Re-upload again: open submissions are not duplicated.
    const third = await uploadPgn(finishedPgn);
    expect((await third.json()).suggestedResults).toBe(0);
  });
});
