/**
 * Rights are per tournament (docs/plans/one-account.md): the account that
 * created it leads it, the accounts it adds are its arbiters, everybody else
 * sees the public pages and nothing more. Direct API calls included.
 */
import { test, expect } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { deleteUserCascade, getUserIdByEmail } from "../../../helpers/db-admin";

const READS = (id: string) => [
  `/api/tournaments/${id}`,
  `/api/tournaments/${id}/players`,
  `/api/tournaments/${id}/standings`,
  `/api/tournaments/${id}/rounds/1`,
  `/api/tournaments/${id}/tiebreaks`,
  `/api/tournaments/${id}/export/excel?type=starting-rank`,
  `/api/tournaments/${id}/audit`,
  `/api/tournaments/${id}/collaborators`,
  `/api/tournaments/${id}/backups`,
  `/api/tournaments/${id}/export/backup`,
  `/api/tournaments/${id}/registrations`,
  `/api/tournaments/${id}/check-ins`,
];

test.describe("someone else's tournament (API)", () => {
  // VIEWER / PLAYER: accounts still stored with a former role.
  for (const role of ["ARBITER", "PLAYER", "VIEWER"] as const) {
    test(`${role}: no read and no change; one account leads here and is an arbiter there`, async ({ roleFactory }) => {
      const a = await roleFactory("ARBITER");
      const b = await roleFactory(role);
      try {
        const config = new TournamentBuilder().swiss().withRounds(3).build();
        const t = await a.driver.createTournament(config);
        const id = t.id as string;
        await a.driver.addPlayersBulk(
          id,
          Array.from({ length: 4 }, (_, i) => ({ name: `Player ${i + 1}`, ratingNational: 1500 + i * 50 })),
        );
        await a.driver.resortPlayers(id);
        await a.driver.generateRound(id);
        const round = await a.driver.getRound(id, 1);
        const game = round.pairings![0];

        for (const path of READS(id)) {
          expect((await b.driver.rawRequest("GET", path)).status, `GET ${path}`).toBe(403);
        }
        const result = { results: [{ pairingId: game.id, result: "WHITE_WIN" }] };
        const changes: Array<[string, string, unknown]> = [
          ["PUT", `/api/tournaments/${id}`, { ...config, name: "hijacked" }],
          ["PATCH", `/api/tournaments/${id}/rounds/1`, result],
          ["PATCH", `/api/tournaments/${id}/rounds/1/pairings`, { deletions: [game.id] }],
          ["POST", `/api/tournaments/${id}/rounds`, {}],
          ["DELETE", `/api/tournaments/${id}/rounds/1`, undefined],
          ["POST", `/api/tournaments/${id}/players`, { name: "Intruder" }],
          ["DELETE", `/api/tournaments/${id}/players/${game.whitePlayerId}`, undefined],
          ["POST", `/api/tournaments/${id}/collaborators`, { userId: await getUserIdByEmail(b.email), permission: "FULL" }],
          ["DELETE", `/api/tournaments/${id}?confirmSlug=${encodeURIComponent(String(t.publicSlug ?? ""))}`, undefined],
        ];
        for (const [method, path, body] of changes) {
          expect((await b.driver.rawRequest(method, path, body)).status, `${method} ${path}`).toBe(403);
        }
        const after = await a.driver.getRound(id, 1);
        expect(after.pairings!.find((p) => p.id === game.id)!.result).toBe("NOT_PLAYED");

        // The tournament's lead adds the account as an arbiter: results, yes; settings, no.
        const added = await a.driver.rawRequest("POST", `/api/tournaments/${id}/collaborators`, {
          userId: await getUserIdByEmail(b.email),
          permission: "OPERATIONS",
        });
        expect(added.status).toBe(201);
        expect((await b.driver.rawRequest("PATCH", `/api/tournaments/${id}/rounds/1`, result)).status).toBe(200);
        expect((await b.driver.rawRequest("PUT", `/api/tournaments/${id}`, { ...config, name: "renamed" })).status).toBe(403);

        // The same account leads its own tournament, closed to the first one.
        const own = await b.driver.createTournament(config);
        expect((await a.driver.rawRequest("GET", `/api/tournaments/${own.id}`)).status).toBe(403);
      } finally {
        await deleteUserCascade(a.email);
        await deleteUserCascade(b.email);
      }
    });
  }

  test("also for a team tournament (SWISS_TEAM)", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    const b = await roleFactory("ARBITER");
    try {
      const t = await a.driver.createTournament(new TournamentBuilder().swissTeam(2).withRounds(3).build());
      for (const path of ["", "/players", "/teams", "/standings"]) {
        expect((await b.driver.rawRequest("GET", `/api/tournaments/${t.id}${path}`)).status, `GET ${path}`).toBe(403);
      }
      expect((await b.driver.rawRequest("POST", `/api/tournaments/${t.id}/teams`, { name: "Intruder Team" })).status).toBe(403);
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(b.email);
    }
  });
});
