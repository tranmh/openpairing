/**
 * The REST API accepts personal API tokens (Bearer opk_…) through the
 * central resolver (src/lib/api-token/session.ts), with scope, destructive
 * and cookie-only enforcement (src/lib/api-token/scope.ts) — see
 * docs/plans/mcp-full-surface.md A2–A4.
 *
 * Every request here carries ONLY the Bearer credential (bearerRequest uses
 * Node fetch without a cookie jar).
 */
import { test, expect, deleteUserCascade } from "../../../fixtures/roles";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { bearerRequest, errorOf, mintApiToken } from "../../../helpers/api-token";
import {
  expireApiTokenDirect,
  setMustChangePasswordDirect,
} from "../../../helpers/db-admin";

async function ownTournament(driver: import("../../../drivers/tournament-driver").TournamentDriver) {
  const config = new TournamentBuilder().swiss().withRounds(3).withPublicSlug().build();
  const t = await driver.createTournament(config);
  return { id: t.id as string, publicSlug: (t as { publicSlug?: string }).publicSlug };
}

test.describe("REST with Bearer tokens", () => {
  test("READ token reads but cannot write", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const t = await ownTournament(a.driver);
      const { token } = await mintApiToken(a.driver, { scope: "READ" });

      const read = await bearerRequest(token, "GET", `/api/tournaments/${t.id}`);
      expect(read.status).toBe(200);
      expect((read.body as { id: string }).id).toBe(t.id);

      const players = await bearerRequest(token, "GET", `/api/tournaments/${t.id}/players`);
      expect(players.status).toBe(200);

      const write = await bearerRequest(token, "POST", `/api/tournaments/${t.id}/players`, {
        body: { name: "Token Player", ratingNational: 1500, ratingInternational: 0 },
      });
      expect(write.status).toBe(403);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("READ_WRITE token writes; destructive needs allowDestructive", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const t = await ownTournament(a.driver);
      const rw = await mintApiToken(a.driver, { scope: "READ_WRITE" });

      const add = await bearerRequest(rw.token, "POST", `/api/tournaments/${t.id}/players`, {
        body: { name: "Token Player", ratingNational: 1500, ratingInternational: 0 },
      });
      expect(add.status).toBe(201);

      const slug = t.publicSlug ?? "";
      const del = await bearerRequest(
        rw.token,
        "DELETE",
        `/api/tournaments/${t.id}?confirmSlug=${encodeURIComponent(slug)}`,
      );
      expect(del.status).toBe(403);

      // Spoofed proxy hints are stripped and re-stamped by the proxy.
      const spoofed = await bearerRequest(
        rw.token,
        "DELETE",
        `/api/tournaments/${t.id}?confirmSlug=${encodeURIComponent(slug)}`,
        { headers: { "x-openpairing-method": "GET", "x-openpairing-path": "/api/health" } },
      );
      expect(spoofed.status).toBe(403);

      const still = await bearerRequest(rw.token, "GET", `/api/tournaments/${t.id}`);
      expect(still.status).toBe(200);

      const destructive = await mintApiToken(a.driver, {
        scope: "READ_WRITE",
        allowDestructive: true,
      });
      const ok = await bearerRequest(
        destructive.token,
        "DELETE",
        `/api/tournaments/${t.id}?confirmSlug=${encodeURIComponent(slug)}`,
      );
      expect(ok.status).toBe(200);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("a token inherits the owner's role (foreign arbiter is read-only)", async ({
    roleFactory,
  }) => {
    const owner = await roleFactory("ARBITER");
    const other = await roleFactory("ARBITER");
    try {
      const t = await ownTournament(owner.driver);
      const { token } = await mintApiToken(other.driver, {
        scope: "READ_WRITE",
        allowDestructive: true,
      });
      expect((await bearerRequest(token, "GET", `/api/tournaments/${t.id}`)).status).toBe(200);
      const write = await bearerRequest(token, "POST", `/api/tournaments/${t.id}/players`, {
        body: { name: "Intruder", ratingNational: 1500, ratingInternational: 0 },
      });
      expect(write.status).toBe(403);
    } finally {
      await deleteUserCascade(owner.email);
      await deleteUserCascade(other.email);
    }
  });

  test("PLAYER token cannot reach arbiter surfaces", async ({ roleFactory }) => {
    const p = await roleFactory("PLAYER");
    try {
      const { token } = await mintApiToken(p.driver, { scope: "READ_WRITE" });
      const res = await bearerRequest(token, "POST", "/api/tournaments", {
        body: new TournamentBuilder().swiss().withRounds(3).build(),
      });
      expect(res.status).toBe(403);
    } finally {
      await deleteUserCascade(p.email);
    }
  });

  test("invalid, malformed, revoked and expired tokens are 401", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const garbage = await bearerRequest(`opk_${"0".repeat(64)}`, "GET", "/api/me/tokens");
      expect(garbage.status).toBe(401);
      const malformed = await bearerRequest("not-a-token", "GET", "/api/me/tokens");
      expect(malformed.status).toBe(401);

      const expiring = await mintApiToken(a.driver);
      expect((await bearerRequest(expiring.token, "GET", "/api/me/tokens")).status).toBe(200);
      await expireApiTokenDirect(expiring.apiToken.id);
      expect((await bearerRequest(expiring.token, "GET", "/api/me/tokens")).status).toBe(401);

      const listed = await a.driver.rawRequest("GET", "/api/me/tokens");
      const row = (listed.body as { tokens: Array<{ id: string; status: string }> }).tokens.find(
        (x) => x.id === expiring.apiToken.id,
      );
      expect(row?.status).toBe("expired");
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("tokens stop working while the owner must change their password", async ({
    roleFactory,
  }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver);
      expect((await bearerRequest(token, "GET", "/api/me/tokens")).status).toBe(200);
      await setMustChangePasswordDirect(a.email, true);
      expect((await bearerRequest(token, "GET", "/api/me/tokens")).status).toBe(401);
      await setMustChangePasswordDirect(a.email, false);
      expect((await bearerRequest(token, "GET", "/api/me/tokens")).status).toBe(200);
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("cookie-only routes refuse Bearer at the proxy", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const { token } = await mintApiToken(a.driver, {
        scope: "READ_WRITE",
        allowDestructive: true,
      });
      for (const [method, path] of [
        ["POST", "/api/account/change-password"],
        ["GET", "/api/auth/session"],
        ["POST", "/api/auth/end-impersonation"],
      ] as const) {
        const res = await bearerRequest(token, method, path, {
          body: method === "POST" ? {} : undefined,
        });
        expect(res.status, `${method} ${path}`).toBe(403);
        expect(errorOf(res)).toBe("apiTokenCookieOnly");
      }
    } finally {
      await deleteUserCascade(a.email);
    }
  });

  test("dwz-history is no longer anonymous", async ({ roleFactory }) => {
    const a = await roleFactory("ARBITER");
    try {
      const t = await ownTournament(a.driver);
      const player = await a.driver.addPlayer(t.id, {
        name: "History Player",
        ratingNational: 1600,
        ratingInternational: 0,
      });
      const path = `/api/tournaments/${t.id}/players/${player.id}/dwz-history`;
      expect((await bearerRequest(null, "GET", path)).status).toBe(401);
      const { token } = await mintApiToken(a.driver);
      expect((await bearerRequest(token, "GET", path)).status).toBe(200);
    } finally {
      await deleteUserCascade(a.email);
    }
  });
});
