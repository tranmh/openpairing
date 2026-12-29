import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8");

/**
 * club-map.tsx (the multi-club directory map) had zero coverage — only its
 * sibling club-location-map.tsx (single-club) has an SSR-guard test. Same
 * defect class matters here: Leaflet touches window/document at import
 * time, so it must only ever load via a `ssr:false` dynamic import.
 */
describe("club-map.tsx (SSR-safe wrapper)", () => {
  const src = read("club-map.tsx");

  it("is a Client Component", () => {
    expect(src).toMatch(/^["']use client["'];?/m);
  });

  it("loads the canvas via dynamic() with ssr:false", () => {
    expect(src).toMatch(/dynamic\(/);
    expect(src).toMatch(/ssr:\s*false/);
  });

  it("does NOT statically import react-leaflet or leaflet", () => {
    expect(src).not.toMatch(/from\s+["']react-leaflet["']/);
    expect(src).not.toMatch(/from\s+["']react-leaflet-cluster["']/);
    expect(src).not.toMatch(/from\s+["']leaflet["']/);
    expect(src).not.toMatch(/import\s+["']leaflet\/dist\/leaflet\.css["']/);
  });

  it("only dynamically imports the club-map-canvas module", () => {
    expect(src).toMatch(/import\(["']\.\/club-map-canvas["']\)/);
  });

  it("shows a fixed-height placeholder while loading (avoids layout shift)", () => {
    expect(src).toMatch(/loading:\s*\(\)\s*=>\s*<div\s+style=\{\{\s*height:\s*480/);
  });
});

describe("club-map-canvas.tsx (Leaflet canvas)", () => {
  const src = read("club-map-canvas.tsx");

  it("statically imports from react-leaflet", () => {
    expect(src).toMatch(/from\s+["']react-leaflet["']/);
  });

  it("imports the cluster group default export", () => {
    expect(src).toMatch(/from\s+["']react-leaflet-cluster["']/);
  });

  it("imports the Leaflet CSS", () => {
    expect(src).toMatch(/import\s+["']leaflet\/dist\/leaflet\.css["']/);
  });

  it("uses the OpenStreetMap tile URL", () => {
    expect(src).toMatch(/tile\.openstreetmap\.org/);
  });

  it("only renders the avgDwz line in the popup when avgDwz is non-null", () => {
    expect(src).toMatch(/m\.avgDwz\s*!=\s*null\s*&&/);
  });
});
