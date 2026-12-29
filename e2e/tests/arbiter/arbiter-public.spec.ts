import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { generatePlayers } from "../../data/player-builder";
import { ApiDriver } from "../../drivers/api-driver";
import { promoteToArbiter } from "../../helpers/db-admin";
import { uniqueId } from "../../helpers/unique-id";

/**
 * Public arbiter profile API surface. We exercise the *resolution* logic plus
 * the contract of every public endpoint without auth — all endpoints must
 * 404 until profileEnabled is true.
 */

test.describe("Public arbiter profile — resolution", () => {
  test("GET /public/arbiters/<slug> returns 404 when profile not enabled", async ({
    driver,
  }) => {
    const slug = `e2e-arb-${Date.now().toString(36)}`;
    // Set a slug but do NOT enable the profile.
    const patch = await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: false,
    });
    expect(patch.status).toBe(200);

    const tournamentsRes = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments`
    );
    expect(tournamentsRes.status).toBe(404);

    const statsRes = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/stats`
    );
    expect(statsRes.status).toBe(404);

    const icalRes = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments.ics`
    );
    expect(icalRes.status).toBe(404);
  });

  test("returns claimed user tournaments when profile enabled", async ({
    driver,
  }) => {
    const slug = `e2e-arb-${Date.now().toString(36)}-x`;
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });

    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug()
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const res = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments`
    );
    expect(res.status).toBe(200);
    const body = res.body as { items: { id: string }[]; total: number };
    expect(body.total).toBeGreaterThanOrEqual(1);
    expect(body.items.find((i) => i.id === tournament.id)).toBeDefined();
  });

  test("stats endpoint returns aggregate counts for claimed user", async ({
    driver,
  }) => {
    const slug = `e2e-arb-${Date.now().toString(36)}-s`;
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });

    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug()
      .build();
    const tournament = await driver.createTournament(config);
    await driver.addPlayersBulk(tournament.id, generatePlayers(4));

    const res = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/stats`
    );
    expect(res.status).toBe(200);
    const body = res.body as {
      tournamentsHosted: number;
      totalPlayers: number;
    };
    expect(body.tournamentsHosted).toBeGreaterThanOrEqual(1);
    expect(body.totalPlayers).toBeGreaterThanOrEqual(4);
  });

  test("iCal feed has VCALENDAR header", async ({ driver }) => {
    const slug = `e2e-arb-${Date.now().toString(36)}-ic`;
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });

    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug()
      .build();
    await driver.createTournament(config);

    const res = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments.ics`
    );
    expect(res.status).toBe(200);
    const body = res.body;
    const text = typeof body === "string" ? body : JSON.stringify(body);
    expect(text).toContain("BEGIN:VCALENDAR");
  });
});

test.describe("Public arbiter profile — slug conflicts", () => {
  test("rejects slug already taken by another user with 409", async ({
    driver,
    playwright,
  }) => {
    const slug = `e2e-arb-conflict-${Date.now().toString(36)}`;
    // Driver-A grabs the slug.
    const a = await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });
    expect(a.status).toBe(200);

    // Driver-B tries to take the same slug.
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const driverB = new ApiDriver(ctx, baseUrl);
      const uidB = uniqueId();
      await driverB.registerUser(
        `Conflict ${uidB}`,
        `${uidB}@test.local`,
        "Test123!"
      );
      await driverB.login(`${uidB}@test.local`, "Test123!");

      const res = await driverB.rawRequest("PATCH", "/api/me/profile", {
        publicSlug: slug,
      });
      expect(res.status).toBe(409);
      const body = res.body as { error: string };
      expect(body.error).toBe("slugTaken");
    } finally {
      await ctx.dispose();
    }
  });
});

test.describe("Public arbiter profile — alias claiming", () => {
  test("claiming an alias by raw name returns the alias row", async ({
    driver,
  }) => {
    const slug = `e2e-arb-claim-${Date.now().toString(36)}`;
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });

    // Create a tournament with a chiefArbiter so an alias row exists.
    const arbName = `Test Arbiter ${Date.now().toString(36)}`;
    const config = new TournamentBuilder()
      .swiss()
      .withRounds(3)
      .withPublicSlug()
      .build();
    const tournament = await driver.createTournament(config);
    // Update with chief arbiter via PUT
    await driver.rawRequest("PUT", `/api/tournaments/${tournament.id}`, {
      ...config,
      chiefArbiter: arbName,
    });

    const claim = await driver.rawRequest("POST", "/api/me/aliases", {
      rawName: arbName,
    });
    expect([200, 201].includes(claim.status)).toBe(true);
    const aliasBody = claim.body as { userId: string | null };
    expect(aliasBody.userId).toBeTruthy();
  });

  test("rejects claim for nonexistent alias", async ({ driver }) => {
    await driver.rawRequest("PATCH", "/api/me/profile", {
      profileEnabled: true,
    });
    const res = await driver.rawRequest("POST", "/api/me/aliases", {
      rawName: "Nobody In The DB Whatsoever 12345",
    });
    expect(res.status).toBe(404);
  });

  test("matches alias whose chiefArbiter was created by ANOTHER user (true alias path)", async ({
    driver,
    playwright,
  }) => {
    const slug = `e2e-arb-cross-${Date.now().toString(36)}`;
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });

    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const driverB = new ApiDriver(ctx, baseUrl);
      const uidB = uniqueId();
      await driverB.registerUser(
        `Other ${uidB}`,
        `${uidB}@test.local`,
        "Test123!"
      );
      await promoteToArbiter(`${uidB}@test.local`);
      await driverB.login(`${uidB}@test.local`, "Test123!");

      const config = new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build();
      const tournament = await driverB.createTournament(config);
      const arbName = `Müller, Martin ${Date.now().toString(36)}`;
      await driverB.rawRequest("PUT", `/api/tournaments/${tournament.id}`, {
        ...config,
        chiefArbiter: arbName,
      });

      // Driver-A claims the alias.
      const claim = await driver.rawRequest("POST", "/api/me/aliases", {
        rawName: arbName,
      });
      expect([200, 201].includes(claim.status)).toBe(true);

      // Tournament must show under driver-A's profile via alias matching only.
      const list = await driver.rawRequest(
        "GET",
        `/api/public/arbiters/${slug}/tournaments`
      );
      expect(list.status).toBe(200);
      const body = list.body as { items: { id: string }[] };
      expect(body.items.find((t) => t.id === tournament.id)).toBeDefined();
    } finally {
      await ctx.dispose();
    }
  });

  test("alias matching survives case variations seen on different uploads", async ({
    driver,
    playwright,
  }) => {
    const slug = `e2e-arb-ci-${Date.now().toString(36)}`;
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });

    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctx = await playwright.request.newContext();
    try {
      const driverB = new ApiDriver(ctx, baseUrl);
      const uidB = uniqueId();
      await driverB.registerUser(
        `Other ${uidB}`,
        `${uidB}@test.local`,
        "Test123!"
      );
      await promoteToArbiter(`${uidB}@test.local`);
      await driverB.login(`${uidB}@test.local`, "Test123!");

      const cA = new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build();
      const tournamentA = await driverB.createTournament(cA);
      const arbName = `Cross, Casing ${Date.now().toString(36)}`;
      await driverB.rawRequest("PUT", `/api/tournaments/${tournamentA.id}`, {
        ...cA,
        chiefArbiter: arbName,
      });

      await driver.rawRequest("POST", "/api/me/aliases", { rawName: arbName });

      const cB = new TournamentBuilder()
        .swiss()
        .withRounds(3)
        .withPublicSlug()
        .build();
      const tournamentB = await driverB.createTournament(cB);
      await driverB.rawRequest("PUT", `/api/tournaments/${tournamentB.id}`, {
        ...cB,
        chiefArbiter: arbName.toUpperCase(),
      });

      const list = await driver.rawRequest(
        "GET",
        `/api/public/arbiters/${slug}/tournaments`
      );
      const ids = (list.body as { items: { id: string }[] }).items.map(
        (t) => t.id
      );
      expect(ids).toContain(tournamentA.id);
      expect(ids).toContain(tournamentB.id);
    } finally {
      await ctx.dispose();
    }
  });
});
