import { test, expect } from "../../fixtures/base";
import { TournamentBuilder } from "../../data/tournament-builder";
import { uniqueId } from "../../helpers/unique-id";

/**
 * Full arbiter journey: log in, configure a public profile, create a
 * tournament, verify it surfaces via the public-arbiter endpoints (page,
 * tournaments, stats, iCal), then claim an alias.
 *
 * Complements `arbiter-public.spec.ts` which tests resolution + slug
 * conflicts in isolation. This spec walks the happy path end-to-end.
 */

test.describe("Arbiter — full setup journey", () => {
  test("set up profile → create tournament → public surface renders all of it", async ({
    driver,
  }) => {
    const slug = `e2e-arb-full-${uniqueId()}`;

    // Configure a public profile.
    const patchRes = await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
      arbiterTitle: "International Arbiter",
      arbiterFederation: "GER",
      bio: "E2E test arbiter for full-journey spec.",
      // Must be one of ALLOWED_ACCENT_COLORS — see src/lib/validations/profile.ts
      accentColor: "#0ea5e9",
    });
    expect(patchRes.status).toBe(200);

    // Create a tournament owned by this arbiter.
    const tName = `E2E Cup ${slug}`;
    const tournament = await driver.createTournament(
      new TournamentBuilder()
        .swiss()
        .withName(tName)
        .withRounds(5)
        .build()
    );
    expect(tournament.id).toBeTruthy();

    // Public arbiter page metadata API — tournaments list.
    const tournamentsRes = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments`
    );
    expect(tournamentsRes.status).toBe(200);
    const body = tournamentsRes.body as {
      items?: Array<{ id: string; name: string }>;
    };
    expect(body.items).toBeDefined();
    expect(body.items?.some((t) => t.id === tournament.id)).toBe(true);

    // Stats endpoint.
    const statsRes = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/stats`
    );
    expect(statsRes.status).toBe(200);

    // iCal feed.
    const icalRes = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments.ics`
    );
    expect(icalRes.status).toBe(200);
    // The response body should be a string starting with VCALENDAR header.
    expect(typeof icalRes.body).toBe("string");
    expect(icalRes.body as string).toContain("BEGIN:VCALENDAR");
  });

  test("disabling profileEnabled hides the public surface (404)", async ({
    driver,
  }) => {
    const slug = `e2e-arb-toggle-${uniqueId()}`;

    // Set a slug, enable, then disable.
    await driver.rawRequest("PATCH", "/api/me/profile", {
      publicSlug: slug,
      profileEnabled: true,
    });
    const enabled = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments`
    );
    expect(enabled.status).toBe(200);

    await driver.rawRequest("PATCH", "/api/me/profile", {
      profileEnabled: false,
    });
    const disabled = await driver.rawRequest(
      "GET",
      `/api/public/arbiters/${slug}/tournaments`
    );
    expect(disabled.status).toBe(404);
  });
});
