import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8");

/**
 * Source-guard tests for the single-club location map. The project's vitest runs
 * in plain Node with no jsdom, so we never render Leaflet; instead we assert the
 * invariants that keep it out of the server bundle. Mirrors landing/map-ssr-guard.
 */
describe("club-location-map.tsx (SSR-safe wrapper)", () => {
  const src = read("club-location-map.tsx");

  it("is a Client Component", () => {
    expect(src).toMatch(/^["']use client["'];?/m);
  });

  it("loads the canvas via dynamic() with ssr:false", () => {
    expect(src).toMatch(/dynamic\(/);
    expect(src).toMatch(/ssr:\s*false/);
  });

  it("does NOT statically import react-leaflet or leaflet", () => {
    expect(src).not.toMatch(/from\s+["']react-leaflet["']/);
    expect(src).not.toMatch(/from\s+["']leaflet["']/);
    expect(src).not.toMatch(/import\s+["']leaflet\/dist\/leaflet\.css["']/);
  });

  it("only dynamically imports the canvas module", () => {
    expect(src).toMatch(/import\(["']\.\/club-location-map-canvas["']\)/);
  });
});

describe("club-location-map-canvas.tsx (Leaflet canvas)", () => {
  const src = read("club-location-map-canvas.tsx");

  it("statically imports from react-leaflet", () => {
    expect(src).toMatch(/from\s+["']react-leaflet["']/);
  });

  it("imports the Leaflet CSS", () => {
    expect(src).toMatch(/import\s+["']leaflet\/dist\/leaflet\.css["']/);
  });

  it("uses the OpenStreetMap tile URL", () => {
    expect(src).toMatch(/tile\.openstreetmap\.org/);
  });
});
