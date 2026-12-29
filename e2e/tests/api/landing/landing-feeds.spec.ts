import { test, expect } from "../../../fixtures/base";

/**
 * Endpoint contracts for the four landing-page feeds. These are public,
 * unauthenticated GETs, so we use the plain `request` fixture (its baseURL is
 * the dev server — see playwright.config.ts `use.baseURL`). The seed
 * (npm run seed, run before the suite) guarantees highlights, IN_PROGRESS
 * tournaments with completed rounds, and tournaments with coordinates exist.
 */
test.describe("Landing public feeds", () => {
  test("GET /api/public/highlights returns an array of well-formed highlights", async ({
    request,
  }) => {
    const res = await request.get("/api/public/highlights");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);

    for (const item of body) {
      expect(typeof item.type).toBe("string");
      expect(typeof item.playerName).toBe("string");
      expect(typeof item.tournamentName).toBe("string");
      expect(typeof item.at).toBe("string");
      // payload is always present (an object), even if empty.
      expect(item).toHaveProperty("payload");
      expect(item.payload).not.toBeNull();
      expect(typeof item.payload).toBe("object");
    }
  });

  test("GET /api/public/live-standings returns individual/team standings, never WAM", async ({
    request,
  }) => {
    const res = await request.get("/api/public/live-standings");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);

    for (const entry of body) {
      expect(typeof entry.tournamentName).toBe("string");
      expect(typeof entry.currentRound).toBe("number");
      expect(["individual", "team"]).toContain(entry.variant);
      // WAM is explicitly excluded from the live ticker.
      expect(entry.variant).not.toBe("wam");

      expect(Array.isArray(entry.top3)).toBe(true);
      expect(entry.top3.length).toBeLessThanOrEqual(3);
      for (const row of entry.top3) {
        expect(typeof row.rank).toBe("number");
        expect(typeof row.name).toBe("string");
        expect(row).toHaveProperty("score");
      }
    }
  });

  test("GET /api/public/tournaments/map returns a coherent points envelope", async ({
    request,
  }) => {
    const res = await request.get("/api/public/tournaments/map");
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(Array.isArray(body.points)).toBe(true);
    expect(typeof body.returned).toBe("number");
    expect(typeof body.matched).toBe("number");
    expect(typeof body.capped).toBe("boolean");

    for (const point of body.points) {
      expect(typeof point.lat).toBe("number");
      expect(typeof point.lng).toBe("number");
      expect(point).toHaveProperty("status");
      expect(point).toHaveProperty("id");
    }

    // Envelope invariants.
    expect(body.returned).toBe(body.points.length);
    expect(body.capped).toBe(body.matched > body.returned);
  });

  test("GET /api/public/tournaments/map?status=IN_PROGRESS filters by status", async ({
    request,
  }) => {
    const res = await request.get(
      "/api/public/tournaments/map?status=IN_PROGRESS",
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.points)).toBe(true);
    for (const point of body.points) {
      expect(point.status).toBe("IN_PROGRESS");
    }
  });

  test("GET /api/public/tournaments/map?type=SWISS filters by type", async ({
    request,
  }) => {
    const res = await request.get("/api/public/tournaments/map?type=SWISS");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.points)).toBe(true);
    for (const point of body.points) {
      expect(point.type).toBe("SWISS");
    }
  });
});
