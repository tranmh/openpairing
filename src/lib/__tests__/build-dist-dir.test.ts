import { describe, expect, it } from "vitest";
import { OFFLINE_BUILD_DIST_DIR, buildDistDir } from "../build-dist-dir";
import { OFFLINE_DIST_DIR, isOfflineBuild } from "../offline/build";

describe("buildDistDir", () => {
  it("is .next without NEXT_DIST_DIR", () => {
    expect(buildDistDir({})).toBe(".next");
    expect(buildDistDir({ NEXT_DIST_DIR: "" })).toBe(".next");
    expect(buildDistDir({ NEXT_DIST_DIR: "   " })).toBe(".next");
  });

  it("is NEXT_DIST_DIR when set (the e2e production build: .next-e2e)", () => {
    expect(buildDistDir({ NEXT_DIST_DIR: ".next-e2e" })).toBe(".next-e2e");
  });

  it("drops a leading ./ and trailing slashes, so the precache globs join it with one /", () => {
    expect(buildDistDir({ NEXT_DIST_DIR: "./.next-e2e/" })).toBe(".next-e2e");
    expect(buildDistDir({ NEXT_DIST_DIR: ".next-e2e//" })).toBe(".next-e2e");
  });
});

describe("buildDistDir — the offline build", () => {
  it("is .next-offline for the offline build (exactly what isOfflineBuild accepts), .next otherwise", () => {
    for (const value of ["offline", "Offline", "1", "yes", ""]) {
      const env = { OPENPAIRING_BUILD: value };
      expect(buildDistDir(env)).toBe(isOfflineBuild(env) ? OFFLINE_DIST_DIR : ".next");
    }
    expect(OFFLINE_BUILD_DIST_DIR).toBe(OFFLINE_DIST_DIR);
  });

  it("NEXT_DIST_DIR wins over the offline build's default (the e2e offline build: .next-e2e-offline)", () => {
    expect(buildDistDir({ OPENPAIRING_BUILD: "offline", NEXT_DIST_DIR: ".next-e2e-offline" })).toBe(".next-e2e-offline");
  });
});
