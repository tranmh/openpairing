import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

/**
 * Route-helper contract (docs/plans/maintainability-refactoring.md Issue 2,
 * src/app/api/CLAUDE.md): a malformed JSON body is a client error. Before the
 * helpers, `await request.json()` threw inside the handler's try and ~90
 * routes answered 500 (and would have alerted the admin). Routes that read
 * their body with `readJson()` / `parseBody()` answer 400.
 *
 * Each route is reached in a state where every check that legitimately runs
 * before the body read passes, so the 400 really comes from the body:
 * pipeline-config routes (stages) need a tournament without rounds (409
 * otherwise), round routes need round 1 (404 otherwise), team routes need a
 * team tournament.
 */

/**
 * A Buffer, not the string "{": with a JSON Content-Type, Playwright sends a
 * string body as-is only when it parses as JSON, and otherwise JSON-encodes
 * it — "{" would arrive as the valid JSON string literal "\"{\"" (playwright-core
 * lib/client/fetch.js, isJsonParsable). A Buffer is always sent verbatim.
 */
const MALFORMED = Buffer.from("{");

type BodyRoute = { method: "PUT" | "PATCH" | "POST"; path: string };

async function expectMalformedBody400(driver: TournamentDriver, routes: BodyRoute[]) {
  for (const { method, path } of routes) {
    // rawRequest sends Content-Type: application/json and the Buffer verbatim.
    const res = await driver.rawRequest(method, path, MALFORMED);
    const body = res.body as { error?: unknown; details?: unknown };
    expect.soft(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBe(400);
    expect.soft(typeof body.error, `${method} ${path}`).toBe("string");
    // The malformed-body 400 carries no Zod details: a `details` here would
    // mean the body parsed and failed validation instead.
    expect.soft(body.details, `${method} ${path}: ${JSON.stringify(res.body)}`).toBeUndefined();
  }
}

test.describe("Malformed JSON body → 400", () => {
  test("tournament routes before round 1 answer 400 with an error message, never 500", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));

    const stages = await driver.rawRequest("GET", `/api/tournaments/${t.id}/stages`);
    expect(stages.status).toBe(200);
    const stageId = (stages.body as { stages: { id: string }[] }).stages[0].id;

    await expectMalformedBody400(driver, [
      { method: "POST", path: `/api/tournaments` },
      { method: "PUT", path: `/api/tournaments/${t.id}/categories` },
      // Stages are editable only while no round exists (409 first otherwise).
      { method: "PATCH", path: `/api/tournaments/${t.id}/stages/${stageId}` },
      { method: "POST", path: `/api/tournaments/${t.id}/players` },
      { method: "PUT", path: `/api/tournaments/${t.id}/prizes` },
      { method: "PUT", path: `/api/tournaments/${t.id}/tiebreaks` },
      { method: "PUT", path: `/api/tournaments/${t.id}/schedule` },
      { method: "POST", path: `/api/tournaments/${t.id}/subgroups` },
      { method: "PUT", path: `/api/tournaments/${t.id}/forbidden-pairs` },
      { method: "POST", path: `/api/tournaments/${t.id}/collaborators` },
      { method: "PUT", path: `/api/tournaments/${t.id}/event` },
    ]);
  });

  test("round routes answer 400 once round 1 exists", async ({ driver }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    await driver.addPlayersBulk(t.id, generatePlayers(4));
    // Round 1 must exist: these routes answer 404 for a missing round before
    // they read the body.
    await driver.generateRound(t.id);

    await expectMalformedBody400(driver, [
      { method: "PUT", path: `/api/tournaments/${t.id}/rounds/1/exclusions` },
      { method: "PATCH", path: `/api/tournaments/${t.id}/rounds/1/pairings` },
      { method: "PUT", path: `/api/tournaments/${t.id}/rounds/1/starting-position` },
    ]);
  });

  test("team routes answer 400 on a team tournament", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().swissTeam(4).build());

    await expectMalformedBody400(driver, [{ method: "POST", path: `/api/tournaments/${t.id}/teams` }]);
  });

  test("auth routes answer 400", async ({ driver }) => {
    await expectMalformedBody400(driver, [
      { method: "POST", path: `/api/auth/forgot-password` },
      { method: "POST", path: `/api/auth/reset-password` },
    ]);
  });

  test("the stage route still answers 404 for an unknown stage before reading the body", async ({
    driver,
  }) => {
    const t = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(3).build(),
    );
    const res = await driver.rawRequest(
      "PATCH",
      `/api/tournaments/${t.id}/stages/does-not-exist`,
      MALFORMED,
    );
    expect(res.status).toBe(404);
  });
});
