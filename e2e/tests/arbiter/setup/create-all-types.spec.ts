import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";

/**
 * Setup A — create + cross-arbiter access for all 7 TournamentType values.
 *
 * Parameterised over the enum to avoid 7 nearly-identical files. For each
 * type we verify:
 *   1. POST /api/tournaments returns 201 with the right type/defaults.
 *   2. The creator can fetch and update the tournament.
 *   3. A different ARBITER (created via arbiterFactory) gets 403 — collaborator
 *      access is not implicit; it has to be granted explicitly.
 */

type TypeSpec = {
  type:
    | "SWISS"
    | "ROUND_ROBIN"
    | "SWISS_TEAM"
    | "RR_TEAM"
    | "WAM"
    | "KNOCKOUT"
    | "KNOCKOUT_TEAM";
  build: () => Record<string, unknown>;
};

const TYPE_SPECS: TypeSpec[] = [
  {
    type: "SWISS",
    build: () => new TournamentBuilder().swiss().withRounds(5).build(),
  },
  {
    type: "ROUND_ROBIN",
    build: () => new TournamentBuilder().roundRobin().withRounds(5).build(),
  },
  {
    type: "SWISS_TEAM",
    build: () =>
      new TournamentBuilder().swissTeam(4).withRounds(5).build(),
  },
  {
    type: "RR_TEAM",
    build: () => new TournamentBuilder().rrTeam(4).withRounds(5).build(),
  },
  {
    type: "WAM",
    build: () => {
      const b = new TournamentBuilder().swiss().withRounds(7).build();
      b.type = "WAM";
      return b;
    },
  },
  {
    type: "KNOCKOUT",
    build: () =>
      new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(3)
        .build(),
  },
  {
    type: "KNOCKOUT_TEAM",
    build: () => {
      const b = new TournamentBuilder()
        .knockout({
          bracketFormat: "SINGLE_ELIMINATION",
          seedingMethod: "BY_RATING",
          gamesPerMatch: 1,
        })
        .withRounds(3)
        .build();
      b.type = "KNOCKOUT_TEAM";
      b.boardCount = 4;
      return b;
    },
  },
];

test.describe("Arbiter setup — create + access for all tournament types", () => {
  for (const spec of TYPE_SPECS) {
    test(`creates ${spec.type} tournament with correct defaults`, async ({
      driver,
    }) => {
      const config = spec.build();
      const created = await driver.createTournament(config);

      expect(created.id).toBeTruthy();
      expect(created.type).toBe(spec.type);
      expect(created.status).toBe("SETUP");
      expect(created.rounds).toBe(config.rounds);

      // Round-trip via GET — confirms the row was persisted, not just echoed.
      const fetched = await driver.getTournament(created.id);
      expect(fetched.id).toBe(created.id);
      expect(fetched.type).toBe(spec.type);
    });

    test(`${spec.type} is editable by creator`, async ({ driver }) => {
      const created = await driver.createTournament(spec.build());
      // Updating the name is the simplest mutation that's allowed for every
      // type at status SETUP.
      const updated = await driver.updateTournament(created.id, {
        name: `${created.name} — edited`,
      });
      expect(updated.name).toContain("— edited");
    });

    test(`${spec.type} is read-only for a different arbiter (GET 200, PUT 403)`, async ({
      driver,
      arbiterFactory,
    }) => {
      const created = await driver.createTournament(spec.build());

      const second = await arbiterFactory();

      // GET — since the arbiter read-only feature, every arbiter may VIEW
      // every tournament (requireTournamentReadAccess), with secrets
      // stripped from the payload.
      const getRes = await second.driver.rawRequest(
        "GET",
        `/api/tournaments/${created.id}`,
      );
      expect(getRes.status).toBe(200);
      const body = getRes.body as { registrationToken?: unknown };
      expect(body.registrationToken).toBeUndefined();

      // PUT — mutations stay blocked (requireTournamentAccess unchanged).
      const putRes = await second.driver.rawRequest(
        "PUT",
        `/api/tournaments/${created.id}`,
        { ...spec.build(), name: "hijacked" },
      );
      expect(putRes.status).toBe(403);
    });
  }
});
