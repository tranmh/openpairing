import { existsSync } from "node:fs";
import path from "node:path";
import { buildDistDir } from "../../build-dist-dir";
import {
  BUILD_DIRS,
  HOSTED_BUILD_STUB,
  OFFLINE_DIST_DIR,
  OFFLINE_DATABASE_PACKAGES,
  buildTracingExcludes,
  isOfflineBuild,
  offlineBuildConfig,
} from "../build";
import * as stub from "../hosted-build-stub";

describe("offlineBuildConfig", () => {
  it("hosted build: the PGlite packages and the demo-data seed resolve to the stub, nothing external, PGlite and the data directory out of the traces", () => {
    const config = offlineBuildConfig({});
    expect(config.serverExternalPackages).toBeUndefined();
    expect(config.turbopack?.resolveAlias).toEqual({
      "@electric-sql/pglite": HOSTED_BUILD_STUB,
      "@electric-sql/pglite-socket": HOSTED_BUILD_STUB,
      "pglite-prisma-adapter": HOSTED_BUILD_STUB,
      "@electric-sql/pglite/contrib/pg_trgm": HOSTED_BUILD_STUB,
      "@electric-sql/pglite/nodefs": HOSTED_BUILD_STUB,
      "@/lib/offline/demo-data/seed-module": HOSTED_BUILD_STUB,
    });
    expect(config.outputFileTracingExcludes).toEqual({
      "**": [
        "node_modules/@electric-sql/**",
        "node_modules/pglite-prisma-adapter/**",
        "offline-data/**",
        "dist-offline/**",
        ".next-e2e/**",
        ".next-e2e-offline/**",
        ".next-offline/**",
      ],
    });
    expect(config.env).toEqual({ OPENPAIRING_TEST_AIDS_BUILD: "0" });
  });

  it.each([
    ["the offline build", { OPENPAIRING_BUILD: "offline" }],
    ["next dev in the offline profile", { OPENPAIRING_PROFILE: "offline" }],
  ])("%s: PGlite external (traced), no alias; admin.yml, data directory and socket aid out", (_name, env) => {
    const config = offlineBuildConfig(env);
    expect(config.turbopack).toBeUndefined();
    // Only the build gets its own build directory (buildDistDir); next dev keeps .next.
    const own = "OPENPAIRING_BUILD" in env ? OFFLINE_DIST_DIR : ".next";
    expect(buildDistDir(env)).toBe(own);
    expect(config.serverExternalPackages).toEqual([...OFFLINE_DATABASE_PACKAGES]);
    expect(config.outputFileTracingExcludes).toEqual({
      "**": [
        "admin.yml",
        "offline-data/**",
        "dist-offline/**",
        "node_modules/@electric-sql/pglite-socket/**",
        ...BUILD_DIRS.filter((d) => d !== own).map((d) => `${d}/**`),
      ],
    });
    expect(config.env).toEqual({ OPENPAIRING_TEST_AIDS_BUILD: "0" });
  });

  it("every build excludes the other build directories from its traces, never its own", () => {
    for (const env of [
      {},
      { NEXT_DIST_DIR: ".next-e2e" },
      { OPENPAIRING_BUILD: "offline" },
      { OPENPAIRING_BUILD: "offline", NEXT_DIST_DIR: ".next-e2e-offline" },
    ]) {
      const excludes = buildTracingExcludes(env)["**"];
      const own = buildDistDir(env);
      expect(excludes).not.toContain(`${own}/**`);
      for (const dir of BUILD_DIRS.filter((d) => d !== own)) expect(excludes).toContain(`${dir}/**`);
    }
  });

  it("the test aids' build switch is inlined as \"1\" only for an offline build asked for it", () => {
    expect(offlineBuildConfig({ OPENPAIRING_BUILD: "offline", OPENPAIRING_TEST_AIDS_BUILD: "1" }).env).toEqual({
      OPENPAIRING_TEST_AIDS_BUILD: "1",
    });
    expect(offlineBuildConfig({ OPENPAIRING_BUILD: "offline", OPENPAIRING_TEST_AIDS_BUILD: "yes" }).env).toEqual({
      OPENPAIRING_TEST_AIDS_BUILD: "0",
    });
    // A hosted build never carries the test aids (PGlite is not even bundled).
    expect(offlineBuildConfig({ OPENPAIRING_TEST_AIDS_BUILD: "1" }).env).toEqual({ OPENPAIRING_TEST_AIDS_BUILD: "0" });
  });

  it("only the exact value 'offline' selects the offline build", () => {
    expect(isOfflineBuild({ OPENPAIRING_BUILD: "offline" })).toBe(true);
    expect(isOfflineBuild({ OPENPAIRING_BUILD: "Offline" })).toBe(false);
    expect(isOfflineBuild({ OPENPAIRING_BUILD: "1" })).toBe(false);
    expect(buildTracingExcludes({ OPENPAIRING_BUILD: "yes" })["**"]).toContain("node_modules/@electric-sql/**");
  });

  it("the alias target is a relative path to an existing file (Turbopack refuses absolute ones)", () => {
    expect(HOSTED_BUILD_STUB.startsWith("./")).toBe(true);
    expect(existsSync(path.join(process.cwd(), HOSTED_BUILD_STUB))).toBe(true);
  });
});

describe("hosted-build-stub", () => {
  it("refuses every use with the way out", async () => {
    const way = /OPENPAIRING_BUILD=offline/;
    expect(() => stub.PGlite.create()).toThrow(way);
    expect(() => new stub.PGlite()).toThrow(way);
    expect(() => new stub.PrismaPGlite()).toThrow(way);
    expect(() => stub.pg_trgm.setup()).toThrow(way);
    expect(() => new stub.NodeFS()).toThrow(way);
    expect(() => stub.seedDatabase()).toThrow(way);
  });
});
