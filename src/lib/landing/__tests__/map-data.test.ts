import { describe, it, expect } from "vitest";
import { MAP_CAP, hasCoords, markerColor, toMapTournament } from "../map-data";

describe("hasCoords", () => {
  it("is false when both coordinates are null", () => {
    expect(hasCoords({ latitude: null, longitude: null })).toBe(false);
  });

  it("is false when only latitude is present", () => {
    expect(hasCoords({ latitude: 52.5, longitude: null })).toBe(false);
  });

  it("is false when only longitude is present", () => {
    expect(hasCoords({ latitude: null, longitude: 13.4 })).toBe(false);
  });

  it("is TRUE for {0, 0} — zero is a valid coordinate", () => {
    expect(hasCoords({ latitude: 0, longitude: 0 })).toBe(true);
  });

  it("is true for ordinary coordinates", () => {
    expect(hasCoords({ latitude: 52.52, longitude: 13.405 })).toBe(true);
  });
});

describe("markerColor", () => {
  it("maps IN_PROGRESS to the live color", () => {
    expect(markerColor("IN_PROGRESS")).toBe("var(--bg-live)");
  });

  it("maps SETUP to the warn color", () => {
    expect(markerColor("SETUP")).toBe("var(--bg-warn)");
  });

  it("maps COMPLETED to the muted color", () => {
    expect(markerColor("COMPLETED")).toBe("var(--bg-muted)");
  });

  it("falls back to the accent color for unknown status", () => {
    expect(markerColor("WHATEVER")).toBe("var(--bg-accent)");
  });
});

describe("toMapTournament", () => {
  const base = {
    id: "t1",
    name: "Spring Open",
    publicSlug: "spring-open",
    status: "IN_PROGRESS",
    type: "SWISS",
  };

  it("returns null when coordinates are missing", () => {
    expect(
      toMapTournament({ ...base, latitude: null, longitude: null }),
    ).toBeNull();
    expect(
      toMapTournament({ ...base, latitude: 52.5, longitude: null }),
    ).toBeNull();
  });

  it("projects fields and derives slug from publicSlug when present", () => {
    expect(
      toMapTournament({ ...base, latitude: 52.52, longitude: 13.405 }),
    ).toEqual({
      id: "t1",
      name: "Spring Open",
      slug: "spring-open",
      lat: 52.52,
      lng: 13.405,
      status: "IN_PROGRESS",
      type: "SWISS",
    });
  });

  it("keeps {0,0} coordinates instead of treating them as missing", () => {
    const r = toMapTournament({ ...base, latitude: 0, longitude: 0 });
    expect(r).not.toBeNull();
    expect(r!.lat).toBe(0);
    expect(r!.lng).toBe(0);
  });

  it("carries a null slug through", () => {
    const r = toMapTournament({
      ...base,
      publicSlug: null,
      latitude: 1,
      longitude: 2,
    });
    expect(r!.slug).toBeNull();
  });
});

describe("MAP_CAP", () => {
  it("is the documented marker ceiling", () => {
    expect(MAP_CAP).toBe(2000);
  });
});
