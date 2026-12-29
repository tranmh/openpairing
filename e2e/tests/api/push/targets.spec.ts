/**
 * GET /api/public/tournaments/[slugOrId]/push/targets
 * (docs/plans/web-push-notifications.md §6): the names the "Notify me"
 * dialog offers, loaded on its first opening instead of by the public
 * layout. Needs push configured on the dev server (see follows.spec.ts);
 * without VAPID keys the route answers 404 and the suite is skipped.
 */
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { uniqueSlug } from "../../../helpers/unique-id";

const targetsUrl = (slug: string) => `/api/public/tournaments/${slug}/push/targets`;

async function skipUnlessPushEnabled(request: APIRequestContext, slug: string) {
  const probe = await request.post(`/api/public/tournaments/${slug}/push/follows/query`, {
    data: { endpoint: "https://probe.invalid/x" },
  });
  test.skip(probe.status() === 404, "push is not configured on the server (VAPID_* env vars)");
}

test.describe("public push targets", () => {
  test("individual tournament: the players by starting rank, no teams", async ({ driver, request }) => {
    const slug = uniqueSlug("push-targets");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
    );
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));
    await skipUnlessPushEnabled(request, slug);
    const players = await driver.getPlayers(tournament.id);

    const res = await request.get(targetsUrl(slug));
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      players: { id: string; name: string; startingRank: number | null; teamName: string | null }[];
      teams: unknown[];
    };
    expect(body.teams).toEqual([]);
    expect(body.players.map((p) => p.id).sort()).toEqual(players.map((p) => p.id).sort());
    for (const p of body.players) {
      expect(Object.keys(p).sort()).toEqual(["id", "name", "startingRank", "teamName"]);
      expect(p.teamName).toBeNull();
    }
    const ranks = body.players.map((p) => p.startingRank ?? 0);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  test("team tournament: the teams, and each player's team name", async ({ driver, request }) => {
    const slug = uniqueSlug("push-targets-team");
    const tournament = await driver.createTournament(
      new TournamentBuilder().swissTeam(2).withRounds(3).withPublicSlug(slug).build(),
    );
    await skipUnlessPushEnabled(request, slug);
    const team = await driver.createTeam(tournament.id, { name: "SK Altbach" });
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));
    const players = await driver.getPlayers(tournament.id);
    await driver.assignMembers(tournament.id, team.id, players.map((p, i) => ({ playerId: p.id, boardNumber: i + 1 })));

    const res = await request.get(targetsUrl(slug));
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { players: { teamName: string | null }[]; teams: { id: string; name: string }[] };
    expect(body.teams).toEqual([{ id: team.id, name: "SK Altbach" }]);
    expect(body.players.map((p) => p.teamName)).toEqual(["SK Altbach", "SK Altbach"]);
  });

  test("404 on a DRAFT tournament", async ({ driver, request }) => {
    const published = uniqueSlug("push-targets-pub");
    await driver.createTournament(new TournamentBuilder().swiss().withRounds(3).withPublicSlug(published).build());
    await skipUnlessPushEnabled(request, published);

    const slug = uniqueSlug("push-targets-draft");
    const tournament = await driver.createTournament({
      ...new TournamentBuilder().swiss().withRounds(3).withPublicSlug(slug).build(),
      visibility: "DRAFT",
    });
    await driver.addPlayersBulk(tournament.id, generatePlayers(2));
    expect((await request.get(targetsUrl(slug))).status()).toBe(404);
    expect((await request.get(targetsUrl(tournament.id))).status()).toBe(404);
  });
});
