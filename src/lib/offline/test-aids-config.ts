/**
 * The switches of the offline profile's test aids (`test-aids.ts`): pure, so
 * the adapter can ask "any requested?" without loading the aids.
 *
 * - `OPENPAIRING_PGLITE_SOCKET_PORT`: also serve the PGlite instance on the
 *   PostgreSQL wire protocol on 127.0.0.1:<port>, for the e2e helpers that
 *   talk to the database with `pg` (`e2e/helpers/db-admin.ts`).
 * - `OPENPAIRING_PGLITE_TRACE_SLOW_MS`: log a top-level query that waits
 *   longer than this many milliseconds, with the caller's stack.
 *
 * Refused when `NODE_ENV=production` (a production build is what the binary
 * ships): the socket would open the database to every local process, and
 * neither aid belongs to the product. The one exception is a production
 * build MADE for the tests: e2e/run.sh `--profile offline` builds the offline
 * build with `OPENPAIRING_TEST_AIDS_BUILD=1`, which next.config.ts inlines at
 * build time (`env`, `src/lib/offline/build.ts`) — a run-time variable
 * cannot switch it on. The binary's build (`scripts/build-offline.mjs`)
 * removes the variable, so the shipped build inlines "0"; its standalone
 * does not even contain the socket package (a dev dependency).
 */

type Env = Readonly<Record<string, string | undefined>>;

export const SOCKET_PORT_VAR = "OPENPAIRING_PGLITE_SOCKET_PORT";
export const TRACE_SLOW_MS_VAR = "OPENPAIRING_PGLITE_TRACE_SLOW_MS";
/** The build-time switch (inlined by next.config.ts' `env`): "1" = a build made for the e2e tests. */
export const TEST_AIDS_BUILD_VAR = "OPENPAIRING_TEST_AIDS_BUILD";

/**
 * Whether this build was made for the e2e tests. Written as the literal
 * `process.env.OPENPAIRING_TEST_AIDS_BUILD` so the bundler replaces it by the
 * value next.config.ts' `env` inlined; under vitest it is read at run time.
 */
function builtForTests(): boolean {
  return process.env.OPENPAIRING_TEST_AIDS_BUILD === "1";
}

export class TestAidsRefusedError extends Error {
  constructor(message: string) {
    super(`[offline] ${message}`);
    this.name = "TestAidsRefusedError";
  }
}

export interface TestAidsConfig {
  socketPort: number | null;
  traceSlowMs: number | null;
}

/** Whether any test aid is asked for (no validation; `testAidsConfig` decides). */
export function testAidsRequested(env: Env = process.env): boolean {
  return Boolean(env[SOCKET_PORT_VAR]?.trim() || env[TRACE_SLOW_MS_VAR]?.trim());
}

function positiveInt(env: Env, name: string, max: number): number | null {
  const raw = env[name]?.trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new TestAidsRefusedError(`${name}=${raw} is not a whole number between 1 and ${max}`);
  }
  return n;
}

/**
 * The aids to start; throws `TestAidsRefusedError` in production (unless the
 * build was made for the tests) or on a malformed value.
 */
export function testAidsConfig(env: Env = process.env, testBuild: boolean = builtForTests()): TestAidsConfig {
  if (!testAidsRequested(env)) return { socketPort: null, traceSlowMs: null };
  if (env.NODE_ENV === "production" && !testBuild) {
    throw new TestAidsRefusedError(
      `${SOCKET_PORT_VAR} / ${TRACE_SLOW_MS_VAR} are test aids and refused when NODE_ENV=production. Unset them.`,
    );
  }
  return {
    socketPort: positiveInt(env, SOCKET_PORT_VAR, 65_535),
    traceSlowMs: positiveInt(env, TRACE_SLOW_MS_VAR, 3_600_000),
  };
}
