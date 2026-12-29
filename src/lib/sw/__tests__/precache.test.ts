import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { getFileManifestEntries, validateGetManifestOptions } from "@serwist/build";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { precacheGlobPatterns } from "../precache";

// The glob resolution `createSerwistRoute` runs (`getFileManifestEntries` of
// @serwist/build, with the route's `globPatterns`), against a project tree.
const FILES: Record<string, number> = {
  ".next/static/chunks/0dashboard4tournaments.js": 180_000,
  ".next/static/chunks/0root4layout.css": 115_000,
  ".next/static/media/07a39a8a4660cc7c-s.p.0r6juujl39pe6.woff2": 23_000,
  ".next/static/lyTm8opMK9jZC6Wfd8Yd_/_buildManifest.js": 2_000,
  "public/icons/icon-192.png": 9_000,
  "public/icons/badge-96.png": 1_000,
  "public/large-photo.jpg": 1_500_000,
  "public/next.svg": 1_400,
};

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "precache-"));
  for (const [file, size] of Object.entries(FILES)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.alloc(size, 1));
  }
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

async function precachedFiles(): Promise<string[]> {
  const options = await validateGetManifestOptions({
    globDirectory: root,
    globPatterns: precacheGlobPatterns(),
  });
  const { manifestEntries } = await getFileManifestEntries(options);
  return (manifestEntries ?? []).map((entry) => entry.url).sort();
}

describe("precacheGlobPatterns", () => {
  it("leaves JS chunks and large public files to the runtime caches", async () => {
    const files = await precachedFiles();
    expect(files).not.toContain(".next/static/chunks/0dashboard4tournaments.js");
    expect(files).not.toContain(".next/static/lyTm8opMK9jZC6Wfd8Yd_/_buildManifest.js");
    expect(files).not.toContain("public/large-photo.jpg");
    expect(files).not.toContain("public/next.svg");
  });

  it("keeps what the offline fallback and notifications need: CSS and the icons", async () => {
    const files = await precachedFiles();
    expect(files).toContain(".next/static/chunks/0root4layout.css");
    expect(files).toContain("public/icons/icon-192.png");
    expect(files).toContain("public/icons/badge-96.png");
  });
});

describe("precacheGlobPatterns — the build directory", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists the CSS of the build directory NEXT_DIST_DIR names (the e2e production build)", () => {
    vi.stubEnv("NEXT_DIST_DIR", ".next-e2e");
    expect(precacheGlobPatterns()).toEqual([".next-e2e/static/**/*.css", "public/icons/**/*"]);
  });

  it("lists the offline build's own directory (.next-offline) for the offline build", () => {
    vi.stubEnv("NEXT_DIST_DIR", "");
    vi.stubEnv("OPENPAIRING_BUILD", "offline");
    expect(precacheGlobPatterns()).toEqual([".next-offline/static/**/*.css", "public/icons/**/*"]);
  });

  it("defaults to .next", () => {
    vi.stubEnv("NEXT_DIST_DIR", "");
    vi.stubEnv("OPENPAIRING_BUILD", "");
    expect(precacheGlobPatterns()).toEqual([".next/static/**/*.css", "public/icons/**/*"]);
  });
});
