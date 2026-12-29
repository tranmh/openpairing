import { describe, it, expect } from "vitest";
import {
  CITY_COORDS,
  coordsForLocation,
  seededCreatedAt,
} from "../landing-seed-helpers";

// ─── coordsForLocation ──────────────────────────────────────

describe("coordsForLocation", () => {
  it("returns coords for a known city", () => {
    expect(coordsForLocation("Berlin, Germany")).toEqual({
      latitude: 52.52,
      longitude: 13.405,
    });
  });

  it("is case-insensitive", () => {
    expect(coordsForLocation("BERLIN, GERMANY")).toEqual(
      coordsForLocation("berlin, germany"),
    );
    expect(coordsForLocation("ZuRiCh, SwItZeRlAnD")).toEqual({
      latitude: 47.377,
      longitude: 8.541,
    });
  });

  it("trims surrounding whitespace", () => {
    expect(coordsForLocation("   Vienna, Austria   ")).toEqual({
      latitude: 48.208,
      longitude: 16.373,
    });
  });

  it("resolves the umlaut spelling Zürich", () => {
    expect(coordsForLocation("Zürich, Switzerland")).toEqual({
      latitude: 47.377,
      longitude: 8.541,
    });
  });

  it("returns null for Online", () => {
    expect(coordsForLocation("Online")).toBeNull();
    expect(coordsForLocation("online")).toBeNull();
  });

  it("returns null for an unknown city", () => {
    expect(coordsForLocation("Atlantis, Nowhere")).toBeNull();
  });

  it("returns null for null / undefined / empty / whitespace", () => {
    expect(coordsForLocation(null)).toBeNull();
    expect(coordsForLocation(undefined)).toBeNull();
    expect(coordsForLocation("")).toBeNull();
    expect(coordsForLocation("   ")).toBeNull();
  });

  it("every CITY_COORDS key resolves through the public function", () => {
    for (const key of Object.keys(CITY_COORDS)) {
      expect(coordsForLocation(key)).not.toBeNull();
    }
  });

  it("covers the cities used by the main TEST tournaments", () => {
    const usedCities = [
      "Berlin, Germany",
      "Vienna, Austria",
      "Zurich, Switzerland",
      "Munich, Germany",
      "Hamburg, Germany",
      "Cologne, Germany",
      "Frankfurt, Germany",
      "Stockholm, Sweden",
      "Copenhagen, Denmark",
      "Paris, France",
      "Zürich, Switzerland",
    ];
    for (const city of usedCities) {
      expect(coordsForLocation(city), city).not.toBeNull();
    }
  });
});

// ─── seededCreatedAt ────────────────────────────────────────

describe("seededCreatedAt", () => {
  // Fixed "now" mid-month so monthsAgo=0 with a small day stays <= now.
  const now = new Date(2026, 5, 17, 12, 0, 0, 0); // 2026-06-17

  function ymKey(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  it("is deterministic for the same index + now", () => {
    expect(seededCreatedAt(7, now).getTime()).toBe(
      seededCreatedAt(7, now).getTime(),
    );
  });

  it("produces >= 6 distinct YYYY-MM buckets over indices 0..29", () => {
    const buckets = new Set<string>();
    for (let i = 0; i < 30; i++) {
      buckets.add(ymKey(seededCreatedAt(i, now)));
    }
    expect(buckets.size).toBeGreaterThanOrEqual(6);
  });

  it("never returns a date after now", () => {
    for (let i = 0; i < 30; i++) {
      expect(seededCreatedAt(i, now).getTime()).toBeLessThanOrEqual(
        now.getTime(),
      );
    }
  });

  it("stays within the last 12 months", () => {
    const earliest = new Date(
      now.getFullYear(),
      now.getMonth() - 12,
      1,
      0,
      0,
      0,
      0,
    );
    for (let i = 0; i < 30; i++) {
      const d = seededCreatedAt(i, now);
      expect(d.getTime()).toBeGreaterThan(earliest.getTime());
      expect(d.getTime()).toBeLessThanOrEqual(now.getTime());
    }
  });

  it("handles index 0 and large indices without leaving the window", () => {
    for (const i of [0, 11, 12, 23, 24, 100, 359]) {
      const d = seededCreatedAt(i, now);
      expect(d.getTime()).toBeLessThanOrEqual(now.getTime());
    }
  });
});
