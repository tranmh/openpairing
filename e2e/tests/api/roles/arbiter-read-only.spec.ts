/**
 * Arbiter read-only access — API contract.
 *
 * Every ARBITER may VIEW every tournament (requireTournamentReadAccess on
 * GET routes) but may not mutate anything (requireTournamentAccess on all
 * POST/PUT/PATCH/DELETE keeps returning 403 for foreign arbiters).
 *
 * Matrix exercised here (arbiter A owns, arbiter B is foreign):
 *   - B GET read-enabled routes        → 200 (root, players, standings,
 *     rounds/1, tiebreaks, export/excel)
 *   - B GET root                        → no registrationToken, no owner email
 *   - B GET protected reads             → 403 (audit, collaborators, backups,
 *     export/backup, registrations, check-ins)
 *   - B mutations                       → 403 (PUT root, POST players,
 *     POST rounds, DELETE root)
 *   - PLAYER / VIEWER GET root          → 403 (read tier is manage-roles only)
 *   - Same GET-200 core on SWISS_TEAM   → guard is type-agnostic
 */
import { test, expect } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { deleteUserCascade } from "../../../helpers/db-admin";

const READ_ENABLED = (id: string) => [
  `/api/tournaments/${id}`,
  `/api/tournaments/${id}/players`,
  `/api/tournaments/${id}/standings`,
  `/api/tournaments/${id}/rounds/1`,
  `/api/tournaments/${id}/tiebreaks`,
  `/api/tournaments/${id}/export/excel?type=starting-rank`,
];

const PROTECTED_READS = (id: string) => [
  `/api/tournaments/${id}/audit`,
  `/api/tournaments/${id}/collaborators`,
  `/api/tournaments/${id}/backups`,
  `/api/tournaments/${id}/export/backup`,
  `/api/tournaments/${id}/registrations`,
  `/api/tournaments/${id}/check-ins`,
];

test.describe("arbiter read-only access (API)", () => {
  test("full matrix on a SWISS tournament with a generated round", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    const b = await roleFactory("ARBITER");
    try {
      const config = new TournamentBuilder().swiss().withRounds(3).build();
      const t = await a.driver.createTournament(config);
      const id = t.id as string;

      await a.driver.addPlayersBulk(
        id,
        Array.from({ length: 4 }, (_, i) => ({
          name: `RO Player ${i + 1}`,
          ratingNational: 1500 + i * 50,
        })),
      );
      await a.driver.resortPlayers(id);
      await a.driver.generateRound(id);

      // ── B (foreign arbiter): read-enabled GETs → 200
      for (const path of READ_ENABLED(id)) {
        const res = await b.driver.rawRequest("GET", path);
        expect(res.status, `GET ${path} for foreign arbiter`).toBe(200);
      }

      // ── secret stripping on the root GET
      const rootRes = await b.driver.rawRequest("GET", `/api/tournaments/${id}`);
      const body = rootRes.body as {
        registrationToken?: unknown;
        createdBy?: { email?: unknown };
      };
      expect(body.registrationToken, "registrationToken must be stripped").toBeUndefined();
      expect(body.createdBy?.email, "owner email must be stripped").toBeUndefined();
      // ...while the owner still sees the contact field:
      const ownRes = await a.driver.rawRequest("GET", `/api/tournaments/${id}`);
      const ownBody = ownRes.body as { createdBy?: { email?: unknown } };
      expect(ownBody.createdBy?.email).toBeDefined();

      // ── B: protected reads → 403
      for (const path of PROTECTED_READS(id)) {
        const res = await b.driver.rawRequest("GET", path);
        expect(res.status, `GET ${path} must stay protected`).toBe(403);
      }

      // ── B: mutations → 403 (mutation guard untouched)
      const put = await b.driver.rawRequest("PUT", `/api/tournaments/${id}`, {
        ...config,
        name: "hijacked",
      });
      expect(put.status, "PUT root").toBe(403);

      const post = await b.driver.rawRequest(
        "POST",
        `/api/tournaments/${id}/players`,
        { name: "Intruder" },
      );
      expect(post.status, "POST players").toBe(403);

      const round = await b.driver.rawRequest(
        "POST",
        `/api/tournaments/${id}/rounds`,
        {},
      );
      expect(round.status, "POST rounds").toBe(403);

      const del = await b.driver.rawRequest(
        "DELETE",
        `/api/tournaments/${id}?confirmSlug=${encodeURIComponent(String(t.publicSlug ?? ""))}`,
      );
      expect(del.status, "DELETE root").toBe(403);
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(b.email);
    }
  });

  test("PLAYER and VIEWER stay locked out of the dashboard read tier", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    const player = await roleFactory("PLAYER");
    const viewer = await roleFactory("VIEWER");
    try {
      const t = await a.driver.createTournament(
        new TournamentBuilder().swiss().withRounds(3).build(),
      );
      const id = t.id as string;

      for (const identity of [player, viewer]) {
        const res = await identity.driver.rawRequest(
          "GET",
          `/api/tournaments/${id}`,
        );
        expect(res.status).toBe(403);
      }
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(player.email);
      await deleteUserCascade(viewer.email);
    }
  });

  test("GET-200 core also holds for a team type (SWISS_TEAM)", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    const b = await roleFactory("ARBITER");
    try {
      const t = await a.driver.createTournament(
        new TournamentBuilder().swissTeam(2).withRounds(3).build(),
      );
      const id = t.id as string;

      for (const path of [
        `/api/tournaments/${id}`,
        `/api/tournaments/${id}/players`,
        `/api/tournaments/${id}/teams`,
        `/api/tournaments/${id}/standings`,
      ]) {
        const res = await b.driver.rawRequest("GET", path);
        expect(res.status, `GET ${path} (team type)`).toBe(200);
      }

      const post = await b.driver.rawRequest(
        "POST",
        `/api/tournaments/${id}/teams`,
        { name: "Intruder Team" },
      );
      expect(post.status, "POST teams").toBe(403);
    } finally {
      await deleteUserCascade(a.email);
      await deleteUserCascade(b.email);
    }
  });
});
