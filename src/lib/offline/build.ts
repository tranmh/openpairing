/**
 * How `next build` handles the offline profile's database packages, per build
 * (docs/plans/offline-single-binary.md, finding 5). Spread into
 * `next.config.ts` (one call), so it uses relative imports only.
 *
 * PGlite is reachable only through the offline profile's lazy import
 * (`client.ts` → `prisma-adapter.ts` → `pglite.ts`). Left alone, Turbopack
 * bundles it into every hosted build: 14 chunks and ≈16 MB of WASM / data
 * assets in `.next/standalone` (measured).
 *
 * - The hosted build (and the hosted `next dev`): the three packages — and
 *   the demo-data seed (`DEMO_SEED_SPECIFIER`) — resolve to
 *   `hosted-build-stub.ts` (Turbopack `resolveAlias`), so nothing of PGlite
 *   or the seed is bundled or traced; the development data directory is excluded
 *   from the route traces.
 * - The offline build (`OPENPAIRING_BUILD=offline`, the binary's) and a
 *   `next dev` in the offline profile: the packages stay external (required
 *   from `node_modules`, traced into `.next/standalone/node_modules`); the
 *   route traces exclude `admin.yml`, the development data directory and the
 *   socket test aid (a dev dependency).
 *
 * Next 16 applies `outputFileTracingExcludes` to the route traces only, not
 * to the proxy's and the instrumentation's (`collect-build-traces.js`,
 * `copyTracedFiles`). Those traced the whole project while
 * `bootstrap-admin.ts` read `admin.yml` through a path computed at run time
 * (Turbopack's "Dynamic filesystem access" warning; fixed there, finding 31 —
 * the hosted build too). `scripts/build-offline.mjs` still removes what must
 * not ship from the offline standalone after the build, as a second line.
 *
 * The offline build writes to its own `distDir` (`OFFLINE_DIST_DIR`), never
 * to `.next`; a `next dev` in the offline profile keeps `.next`. The build
 * directory itself is `buildDistDir()` (`src/lib/build-dist-dir.ts`, set by
 * next.config.ts), the one definition the service worker's precache list
 * reads too; NEXT_DIST_DIR overrides it (the e2e offline build,
 * `.next-e2e-offline`).
 *
 * Every build's traces exclude the other build directories (`BUILD_DIRS`:
 * `.next`, the e2e builds `.next-e2e` / `.next-e2e-offline` and `.next-offline`,
 * ≈ 1 GB each; never its own): a whole-project trace (finding 31) must never copy one into the
 * Docker image or the binary.
 *
 * The test aids' build switch (`OPENPAIRING_TEST_AIDS_BUILD`, `env` below):
 * inlined at build time, "1" only when the build's environment says so —
 * e2e/run.sh's offline-profile production build. `scripts/build-offline.mjs`
 * (the binary's build) removes the variable from its environment, so the
 * shipped build inlines "0" and its production server refuses the test aids
 * whatever the run-time environment says (`test-aids-config.ts`).
 */
import { OFFLINE_BUILD_DIST_DIR, buildDistDir } from "../build-dist-dir";
import { TEST_AIDS_BUILD_VAR } from "./test-aids-config";
import { isOfflineProfile } from "./profile";

type Env = Readonly<Record<string, string | undefined>>;

export const OFFLINE_BUILD_VAR = "OPENPAIRING_BUILD";

/** The offline profile's database packages: never bundled, traced only offline. */
export const OFFLINE_DATABASE_PACKAGES = [
  "@electric-sql/pglite",
  "@electric-sql/pglite-socket",
  "pglite-prisma-adapter",
] as const;

export function isOfflineBuild(env: Env = process.env): boolean {
  return env[OFFLINE_BUILD_VAR] === "offline";
}

/** The project's build directories: `.next`, the e2e builds, the offline build. */
export const BUILD_DIRS = [".next", ".next-e2e", ".next-e2e-offline", OFFLINE_BUILD_DIST_DIR] as const;

/** Those of them a build must not trace: all but its own (whose server files its standalone needs). */
function otherBuildDirs(env: Env): string[] {
  const own = buildDistDir(env);
  return BUILD_DIRS.filter((dir) => dir !== own).map((dir) => `${dir}/**`);
}

/** `outputFileTracingExcludes`, by build ("**" = every route and the server trace). */
export function buildTracingExcludes(env: Env = process.env): Record<string, string[]> {
  if (carriesOfflineProfile(env)) {
    return {
      "**": [
        "admin.yml",
        "offline-data/**",
        "dist-offline/**",
        "node_modules/@electric-sql/pglite-socket/**",
        ...otherBuildDirs(env),
      ],
    };
  }
  return {
    "**": [
      "node_modules/@electric-sql/**",
      "node_modules/pglite-prisma-adapter/**",
      "offline-data/**",
      "dist-offline/**",
      ...otherBuildDirs(env),
    ],
  };
}

/** What the offline database packages resolve to in a hosted build (relative: Turbopack refuses absolute alias paths). */
export const HOSTED_BUILD_STUB = "./src/lib/offline/hosted-build-stub.ts";

/** The import specifiers of those packages the offline modules use. */
const OFFLINE_DATABASE_SPECIFIERS = [
  ...OFFLINE_DATABASE_PACKAGES,
  "@electric-sql/pglite/contrib/pg_trgm",
  "@electric-sql/pglite/nodefs",
];

/**
 * The demo-data seed (`prisma/seed/run.ts`, Phase 2c), imported by the
 * offline server only through this specifier (`demo-data/service.ts`, lazy).
 * A hosted build resolves it to the stub: neither the seed nor what only it
 * imports is bundled or traced into a hosted `.next/standalone`.
 */
export const DEMO_SEED_SPECIFIER = "@/lib/offline/demo-data/seed-module";

/** Whether this build / dev server carries the offline profile. */
function carriesOfflineProfile(env: Env): boolean {
  return isOfflineBuild(env) || isOfflineProfile(env);
}

/**
 * The offline build's own build directory (finding 16): it never overwrites
 * the hosted / development `.next`, and `scripts/build-offline.mjs` moves its
 * standalone output to `OFFLINE_BUILD_OUTPUT` and removes the rest, so no
 * copy of the project's spec files stays where vitest, ESLint or tsc look.
 */
export const OFFLINE_DIST_DIR = OFFLINE_BUILD_DIST_DIR;
/** Where the offline standalone ends up: under `node_modules`, which vitest, ESLint, tsc and git all skip. */
export const OFFLINE_BUILD_OUTPUT = "node_modules/.cache/openpairing-offline";

/**
 * The offline build's fixed build id (`scripts/build-offline.mjs` sets it to
 * the binary's version): Next otherwise draws a random one per build, and the
 * app archive of two builds of one commit would differ in it.
 */
export const OFFLINE_BUILD_ID_VAR = "OPENPAIRING_BUILD_ID";

export interface OfflineBuildConfig {
  env: Record<string, string>;
  generateBuildId?: () => Promise<string>;
  outputFileTracingExcludes: Record<string, string[]>;
  serverExternalPackages?: string[];
  turbopack?: { resolveAlias: Record<string, string> };
}

/** The part of the Next config this module owns. */
export function offlineBuildConfig(env: Env = process.env): OfflineBuildConfig {
  const outputFileTracingExcludes = buildTracingExcludes(env);
  // Always defined, so the inlined value is a literal in every build.
  const inlined = { [TEST_AIDS_BUILD_VAR]: carriesOfflineProfile(env) && env[TEST_AIDS_BUILD_VAR] === "1" ? "1" : "0" };
  if (carriesOfflineProfile(env)) {
    const buildId = env[OFFLINE_BUILD_ID_VAR]?.trim();
    return {
      env: inlined,
      ...(isOfflineBuild(env) && buildId ? { generateBuildId: async () => buildId } : {}),
      outputFileTracingExcludes,
      serverExternalPackages: [...OFFLINE_DATABASE_PACKAGES],
    };
  }
  return {
    env: inlined,
    outputFileTracingExcludes,
    turbopack: {
      resolveAlias: Object.fromEntries(
        [...OFFLINE_DATABASE_SPECIFIERS, DEMO_SEED_SPECIFIER].map((spec) => [spec, HOSTED_BUILD_STUB]),
      ),
    },
  };
}
