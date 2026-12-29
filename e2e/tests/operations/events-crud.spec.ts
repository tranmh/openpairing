import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { ApiDriver } from "../../drivers/api-driver";
import { uniqueId } from "../../helpers/unique-id";
import { promoteToArbiter } from "../../helpers/db-admin";

test.describe("Events CRUD + cross-owner attach guard", () => {
  test("create, read, update, attach tournament, detach, delete", async ({
    driver,
  }) => {
    // Create event
    const create = await driver.rawRequest("POST", "/api/events", {
      name: `E2E Event ${uniqueId()}`,
      publicSlug: "",
      description: "Created by e2e test",
      location: "Zürich",
      latitude: 47.37,
      longitude: 8.54,
      dateFrom: "2026-05-02",
      dateTo: "2026-05-04",
      organizer: "ZSG",
      website: "",
      email: "info@example.com",
      heroImageUrl: "",
    });
    expect(create.status).toBe(201);
    const event = create.body as { id: string; publicSlug: string };
    expect(event.publicSlug).toMatch(/^[a-z0-9-]+$/);

    // Read
    const read = await driver.rawRequest("GET", `/api/events/${event.id}`);
    expect(read.status).toBe(200);
    expect(
      (read.body as { tournaments: unknown[] }).tournaments,
    ).toEqual([]);

    // Update
    const upd = await driver.rawRequest("PUT", `/api/events/${event.id}`, {
      name: "E2E Event Updated",
      publicSlug: event.publicSlug,
      description: "",
      location: "Bern",
      latitude: null,
      longitude: null,
      dateFrom: "",
      dateTo: "",
      organizer: "",
      website: "",
      email: "",
      heroImageUrl: "",
    });
    expect(upd.status).toBe(200);
    expect((upd.body as { name: string }).name).toBe("E2E Event Updated");

    // Create a tournament and attach to event
    const tournament = await driver.createTournament(
      new TournamentBuilder().swiss().withRounds(5).build(),
    );
    const attach = await driver.rawRequest(
      "PUT",
      `/api/tournaments/${tournament.id}/event`,
      { eventId: event.id },
    );
    expect(attach.status).toBe(200);

    const readAfter = await driver.rawRequest(
      "GET",
      `/api/events/${event.id}`,
    );
    expect(
      (readAfter.body as { tournaments: { id: string }[] }).tournaments,
    ).toHaveLength(1);

    // Detach
    const detach = await driver.rawRequest(
      "PUT",
      `/api/tournaments/${tournament.id}/event`,
      { eventId: null },
    );
    expect(detach.status).toBe(200);

    const readAfterDetach = await driver.rawRequest(
      "GET",
      `/api/events/${event.id}`,
    );
    expect(
      (readAfterDetach.body as { tournaments: unknown[] }).tournaments,
    ).toEqual([]);

    // Delete event
    const del = await driver.rawRequest(
      "DELETE",
      `/api/events/${event.id}`,
    );
    expect(del.status).toBe(200);

    const final = await driver.rawRequest("GET", `/api/events/${event.id}`);
    expect(final.status).toBe(404);

    // Tournament still exists — SetNull preserves it
    const trnAfter = await driver.rawRequest(
      "GET",
      `/api/tournaments/${tournament.id}`,
    );
    expect(trnAfter.status).toBe(200);
  });

  test("rejects attaching to another arbiter's event (cross-owner)", async ({
    driver,
    playwright,
  }) => {
    // Owner A (driver fixture) creates an event
    const create = await driver.rawRequest("POST", "/api/events", {
      name: `Owner-A Event ${uniqueId()}`,
      publicSlug: "",
      description: "",
      location: "",
      latitude: null,
      longitude: null,
      dateFrom: "",
      dateTo: "",
      organizer: "",
      website: "",
      email: "",
      heroImageUrl: "",
    });
    expect(create.status).toBe(201);
    const eventA = create.body as { id: string };

    // Owner B uses an isolated request context so cookies don't collide.
    const baseUrl = process.env.BASE_URL || "http://localhost:3000";
    const ctxB = await playwright.request.newContext();
    try {
      const driverB = new ApiDriver(ctxB, baseUrl);
      const u = uniqueId();
      const emailB = `${u}@test.local`;
      await driverB.registerUser(`Owner B ${u}`, emailB, "Test123!");
      await promoteToArbiter(emailB);
      await driverB.login(emailB, "Test123!");

      // Owner B creates their own tournament
      const trn = await driverB.createTournament(
        new TournamentBuilder()
          .swiss()
          .withRounds(5)
          .withName(`Owner-B Trn ${u}`)
          .build(),
      );

      // Owner B tries to attach their tournament to A's event → 403
      const attempt = await driverB.rawRequest(
        "PUT",
        `/api/tournaments/${trn.id}/event`,
        { eventId: eventA.id },
      );
      expect(attempt.status).toBe(403);

      // Detaching is always allowed (eventId = null)
      const detach = await driverB.rawRequest(
        "PUT",
        `/api/tournaments/${trn.id}/event`,
        { eventId: null },
      );
      expect(detach.status).toBe(200);
    } finally {
      await ctxB.dispose();
    }
  });
});
