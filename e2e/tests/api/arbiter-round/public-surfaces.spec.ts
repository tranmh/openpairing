import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { allWhiteWins } from "../../../data/result-generators";
import { uniqueSlug } from "../../../helpers/unique-id";

/**
 * Arbiter feedback round (docs/plans/arbiter-feedback-round-verband-bezirk.md),
 * WS3 — items 9 and 14.
 *
 * Item 9 (commit d2099654) — deactivated players used to be filtered out of
 * the public players page entirely (`active: true` in the Prisma `where`).
 * Arbiters pre-register players deactivated and flip them active on arrival,
 * so a deactivated player disappearing from the public roster was confusing.
 * The fix keeps them visible everywhere (public players page + public JSON
 * export), dimmed and tagged "inaktiv", with an "X aktiv / Y gemeldet" count.
 *
 * Item 14 — the public + dashboard standings footer used to concatenate
 * five separate keys with an English "s" plural suffix and, per the plan,
 * could show the completed-round count where the total round count belonged
 * ("von 3 Runden" when the tournament actually has 5 rounds). The fix is one
 * ICU key, `standings.standingsFooter`, fed `total: tournament.rounds` and
 * `completed: completedRounds.length` — this spec plays exactly 3 of 5
 * configured rounds and asserts the footer reads ".. von 5 Runden (3
 * abgeschlossen)", not the round-count regression.
 */

test.describe("Arbiter feedback round — public surfaces (items 9 + 14)", () => {
  test("deactivated player stays visible (players page + JSON export) and standings footer shows round X of Y", async ({
    driver,
    request,
  }) => {
    const slug = uniqueSlug("arbiter-round-pub");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(6));

    // Play exactly 3 of the 5 configured rounds so completedRounds.length (3)
    // and tournament.rounds (5) diverge — the regression this guards against
    // only shows up when total != completed.
    for (let r = 1; r <= 3; r++) {
      await driver.generateRound(tournament.id);
      const pairings = await driver.getPairings(tournament.id, r);
      await driver.submitResults(tournament.id, r, allWhiteWins(pairings));
    }

    // Deactivate one player AFTER all pairing/results are in, so the
    // deactivation can't perturb pairing generation (odd-count byes etc.) —
    // it only needs to affect the public-visibility surfaces under test.
    const players = await driver.getPlayers(tournament.id);
    const deactivated = players[2]!;
    // The `active` toggle (withdraw/reinstate semantic) lives on PATCH — the
    // full-replace PUT ignores it entirely.
    const deactivateRes = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${tournament.id}/players/${deactivated.id}`,
      { active: false },
    );
    expect(deactivateRes.status).toBe(200);

    // ── Item 9a: public players page keeps the deactivated player's name
    // visible and tags it "inaktiv", with a "5 aktiv / 6 gemeldet" count.
    const playersRes = await request.get(`/public/tournaments/${slug}/players`);
    expect(playersRes.status()).toBe(200);
    const playersHtml = await playersRes.text();
    expect(playersHtml).toContain(deactivated.name);
    expect(playersHtml).toContain("inaktiv");
    expect(playersHtml).toContain("5 aktiv / 6 gemeldet");

    // ── Item 9b: public players.json export mirrors the same visibility —
    // the deactivated player is present with `active: false`, and the
    // envelope's count/total distinguish active (5) from registered (6).
    const jsonRes = await request.get(
      `/api/public/tournaments/${slug}/players.json`,
    );
    expect(jsonRes.status()).toBe(200);
    const envelope = await jsonRes.json();
    expect(envelope.data.total).toBe(6);
    expect(envelope.data.count).toBe(5);
    const deactivatedEntry = envelope.data.players.find(
      (p: { id: string }) => p.id === deactivated.id,
    );
    expect(deactivatedEntry).toBeTruthy();
    expect(deactivatedEntry.active).toBe(false);

    // ── Item 14a: public tournament overview standings footer reads
    // "Rangliste nach Runde 3 von 5 Runden (3 abgeschlossen)." — round is the
    // last COMPLETED round (3), total is tournament.rounds (5), not the
    // completed count masquerading as the total.
    //
    // NOTE: a DRAFT/unpublished tournament would 404 here but still return
    // HTTP 200 (notFound() streams a 200 body app-wide) — asserting on body
    // content, not just status, is deliberate.
    const indexRes = await request.get(`/public/tournaments/${slug}`);
    expect(indexRes.status()).toBe(200);
    const indexHtml = await indexRes.text();
    expect(indexHtml).toMatch(
      /Rangliste nach Runde 3 von 5 Runden \(3 abgeschlossen\)\./,
    );
    // Regression guard: the old five-key concatenation could render the
    // completed-round count where the total belonged.
    expect(indexHtml).not.toMatch(/von 3 Runden/);

    // ── Item 14b: the dashboard standings page (arbiter-authenticated)
    // renders the identical ICU key with the same numbers. The `request`
    // fixture shares the driver's cookie jar, so this should be a normal
    // 200 render rather than a redirect to /login.
    const dashboardRes = await request.get(
      `/tournaments/${tournament.id}/standings`,
    );
    expect(dashboardRes.status()).toBe(200);
    const dashboardHtml = await dashboardRes.text();
    expect(dashboardHtml).toMatch(
      /Rangliste nach Runde 3 von 5 Runden \(3 abgeschlossen\)\./,
    );
    expect(dashboardHtml).not.toMatch(/von 3 Runden/);
  });
});
