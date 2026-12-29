#!/usr/bin/env node
/**
 * The offline build (docs/plans/offline-single-binary.md, Phase 1 "Build
 * isolation", finding 16): `next build` with OPENPAIRING_BUILD=offline, then
 * the checks and the clean-up Next's config cannot do.
 *
 * Next 16 applies `outputFileTracingExcludes` only to the route traces; the
 * proxy's and the instrumentation's traces reached the whole project until
 * finding 31 (`bootstrap-admin.ts`), and any new dynamic path could do it again, so a
 * development checkout's generated `admin.yml` (a password) and its
 * `offline-data/` (a database) would land in the standalone output; and Next
 * copies the checkout's `.env*` files into it on purpose (they would carry
 * the developer's DATABASE_URL, AUTH_SECRET, SMTP password, … into the binary
 * and override the offline profile's own settings). All are removed here, and
 * the build fails when PGlite is missing from the output or the socket test
 * aid is in it.
 *
 * Where things go (finding 16): the whole-project trace also copies every
 * source and spec file into the standalone output, and a standalone left in
 * `.next/` made `npm test` run 230 copied spec files. So:
 * - the build writes to its own build directory `.next-offline`
 *   (`distDir`, `src/lib/offline/build.ts`): the hosted / development `.next`
 *   is never touched;
 * - the runnable standalone (with `static/` and `public/` copied in, as Next's
 *   standalone docs require) is moved to
 *   `node_modules/.cache/openpairing-offline/standalone` — skipped by vitest,
 *   ESLint, tsc and git alike — and `.next-offline` is removed;
 * - `next build` rewrites `next-env.d.ts` and may add the build directory's
 *   types to `tsconfig.json`: both are put back byte for byte;
 * - all of that also on failure and on Ctrl-C.
 *
 * Phase 2: then the single-file binaries (`scripts/offline/package-binary.ts`):
 * dist-offline/openpairing-<version>-linux-x64, …-win-x64.exe and
 * dist-offline/manifest.json. Version = package.json version + short commit
 * (+ "-dirty" for a working tree with changes); it is also Next's build id,
 * so two builds of one commit give the same app archive.
 *
 * Usage (from the repository root):
 *   node scripts/build-offline.mjs                       standalone + both binaries
 *   node scripts/build-offline.mjs --targets linux-x64   one target
 *   node scripts/build-offline.mjs --no-binary           standalone only (Phase 1)
 *   node scripts/build-offline.mjs --package-only        binaries from the standalone already built
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

/** The offline build's build directory (`OFFLINE_DIST_DIR` in src/lib/offline/build.ts). */
export const DIST_DIR = ".next-offline";
/** Where the standalone output ends up (`OFFLINE_BUILD_OUTPUT` in src/lib/offline/build.ts). */
export const OUTPUT_DIR = "node_modules/.cache/openpairing-offline";
/** Files `next build` rewrites in the checkout: restored afterwards. */
export const RESTORED_FILES = ["next-env.d.ts", "tsconfig.json"];

/**
 * Never shipped in the offline standalone. `dist-offline`: the built binaries
 * themselves (≈ 300 MB) — the proxy / instrumentation traces copy them in
 * whenever the checkout holds them (measured, finding 31: the trace excludes
 * of `build.ts` do not reach those two traces).
 */
export const NEVER_SHIPPED = ["admin.yml", "offline-data", "dist-offline"];
/** Must be in it (the binary's database). */
export const MUST_SHIP = ["node_modules/@electric-sql/pglite/package.json", "node_modules/pglite-prisma-adapter/package.json"];
/** A dev dependency: must not be in it. */
export const MUST_NOT_SHIP = ["node_modules/@electric-sql/pglite-socket"];

const distDir = join(ROOT, DIST_DIR);
const output = join(ROOT, OUTPUT_DIR);
/** The binary build's cache (downloads, Java runtimes, SEA work files): kept between builds, never in the standalone. */
export const BINARY_CACHE_DIR = "node_modules/.cache/openpairing-offline-build";
/** Where the binaries go (gitignored; outside what vitest / ESLint / tsc look at: no sources in it). */
export const BINARY_DIR = "dist-offline";

/** package.json version + short commit (+ "-dirty"). */
export function binaryVersion() {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  const commit = git("rev-parse", "HEAD");
  const dirty = git("status", "--porcelain").length > 0;
  return { version: `${pkg.version}-${commit.slice(0, 7)}${dirty ? "-dirty" : ""}`, commit };
}

function option(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Runs the packager (TypeScript: it shares the archive format with the launcher) through tsx. */
function packageBinaryFiles(versionInfo) {
  const options = {
    root: ROOT,
    standalone: join(output, "standalone"),
    targets: (option("--targets") ?? "linux-x64,win-x64").split(",").map((t) => t.trim()).filter(Boolean),
    outDir: join(ROOT, BINARY_DIR),
    cacheDir: join(ROOT, BINARY_CACHE_DIR),
    version: versionInfo.version,
    commit: versionInfo.commit,
  };
  rmSync(options.outDir, { recursive: true, force: true });
  return new Promise((resolve) => {
    const child = spawn("npx", ["tsx", "scripts/offline/package-binary.ts", JSON.stringify(options)], { cwd: ROOT, stdio: "inherit" });
    child.on("exit", (code, signal) => resolve(signal ? 130 : (code ?? 1)));
  });
}

/** The bytes of the files `next build` may rewrite (null = absent). */
function snapshot() {
  return RESTORED_FILES.map((name) => {
    const file = join(ROOT, name);
    return { file, bytes: existsSync(file) ? readFileSync(file) : null };
  });
}

function restore(saved) {
  for (const { file, bytes } of saved) {
    if (bytes === null) rmSync(file, { force: true });
    else if (!existsSync(file) || !readFileSync(file).equals(bytes)) writeFileSync(file, bytes);
  }
}

/**
 * Variables of the caller's environment the binary's build ignores: it always
 * builds into `DIST_DIR` (an inherited `NEXT_DIST_DIR` — e2e/run.sh exports
 * one — would move it elsewhere, and this script reads `DIST_DIR`), and it
 * is never a build for the tests (`OPENPAIRING_TEST_AIDS_BUILD`, which would
 * let the production server open the PGlite test socket).
 */
export const IGNORED_BUILD_VARS = ["NEXT_DIST_DIR", "OPENPAIRING_TEST_AIDS_BUILD"];

/** The environment of the binary's `next build`. */
export function offlineBuildEnv(env, buildId) {
  const out = { ...env, OPENPAIRING_BUILD: "offline", OPENPAIRING_BUILD_ID: buildId };
  for (const name of IGNORED_BUILD_VARS) delete out[name];
  return out;
}

function runBuild(buildId) {
  return new Promise((resolve) => {
    const child = spawn("npx", ["next", "build"], {
      cwd: ROOT,
      stdio: "inherit",
      env: offlineBuildEnv(process.env, buildId),
    });
    // Ctrl-C reaches the child through the terminal; wait for it, then clean up.
    const ignore = () => {};
    process.on("SIGINT", ignore);
    process.on("SIGTERM", ignore);
    child.on("exit", (code, signal) => {
      process.off("SIGINT", ignore);
      process.off("SIGTERM", ignore);
      resolve(signal ? 130 : (code ?? 1));
    });
  });
}

/** Removes what must not ship, checks the rest; returns the problems. */
function checkStandalone(standalone) {
  const envFiles = readdirSync(standalone).filter((name) => name === ".env" || name.startsWith(".env."));
  for (const entry of [...NEVER_SHIPPED, ...envFiles]) {
    rmSync(join(standalone, entry), { recursive: true, force: true });
  }
  const missing = MUST_SHIP.filter((p) => !existsSync(join(standalone, p)));
  const unwanted = [...MUST_NOT_SHIP, ...NEVER_SHIPPED, ...envFiles].filter((p) => existsSync(join(standalone, p)));
  return missing.length > 0 || unwanted.length > 0
    ? `missing ${JSON.stringify(missing)}, unwanted ${JSON.stringify(unwanted)}`
    : null;
}

async function main() {
  const versionInfo = binaryVersion();
  if (process.argv.includes("--package-only")) {
    if (!existsSync(join(output, "standalone", "server.js"))) throw new Error(`no standalone build in ${OUTPUT_DIR}: run without --package-only`);
    process.exitCode = await packageBinaryFiles(versionInfo);
    return;
  }
  const saved = snapshot();
  // A stale output would keep files this build no longer traces (and the
  // whole-project trace would copy it into the new one).
  rmSync(distDir, { recursive: true, force: true });
  rmSync(output, { recursive: true, force: true });
  let status = 1;
  try {
    status = await runBuild(versionInfo.version);
    if (status !== 0) return;
    const standalone = join(distDir, "standalone");
    const problem = checkStandalone(standalone);
    if (problem) {
      console.error(`[build-offline] standalone output wrong: ${problem}`);
      status = 1;
      return;
    }
    // What `next start` would serve from the build directory, inside the standalone.
    cpSync(join(distDir, "static"), join(standalone, DIST_DIR, "static"), { recursive: true });
    if (existsSync(join(ROOT, "public"))) cpSync(join(ROOT, "public"), join(standalone, "public"), { recursive: true });
    mkdirSync(dirname(join(output, "standalone")), { recursive: true });
    renameSync(standalone, join(output, "standalone"));
    console.log(
      `[build-offline] ${OUTPUT_DIR}/standalone: PGlite in, socket test aid / admin.yml / offline-data / .env* out`,
    );
  } finally {
    rmSync(distDir, { recursive: true, force: true });
    restore(saved);
    if (status !== 0) rmSync(output, { recursive: true, force: true });
    // The early returns above leave through here: a failed build must not exit 0.
    if (status !== 0) process.exitCode = status;
  }
  if (status === 0 && !process.argv.includes("--no-binary")) status = await packageBinaryFiles(versionInfo);
  process.exitCode = status;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
