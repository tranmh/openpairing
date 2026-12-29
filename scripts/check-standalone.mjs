#!/usr/bin/env node
/**
 * Guard of the hosted build output (docs/plans/offline-single-binary.md,
 * finding 32): fails when `.next/standalone` carries more of the project than
 * the hosted image needs.
 *
 *   node scripts/check-standalone.mjs [dir]      (default .next/standalone)
 *
 * Why: a module that reads a file through a path computed at run time makes
 * Turbopack trace the WHOLE project into the proxy / instrumentation traces
 * (Turbopack's "Dynamic filesystem access" warning), and the Dockerfile copies
 * `.next/standalone` into the image as it is — finding 31 shipped `docs/`,
 * `e2e/`, `src/`, `scripts/` that way, and nothing failed. This check is the
 * tripwire.
 *
 * Where it runs: the Dockerfile's build stage, right after `npm run build`
 * — so every image `scripts/deploy.sh` builds and ships passes it, and a
 * failure stops the image build. Not after a local `npm run build`: a
 * developer's `.env` / `admin.yml` are traced there legitimately (and are
 * kept out of the image by `.dockerignore`; `deploy.sh` checks the image for
 * them). In the Docker build context they do not exist, so they are not
 * this check's concern.
 *
 * The rules (`evaluateStandalone`, pure, unit-tested):
 *   - no file under a project directory the image never needs from the trace:
 *     `docs/`, `e2e/`, `offline/`, `dist-offline/`, `scripts/`, `.claude/`,
 *     `.next-offline/`, `.next-e2e/`, `.next-e2e-offline/`, `offline-data/`
 *     (so it checks a standalone built into `.next`, the image's);
 *   - under `src/` only the pinned files (`SRC_ALLOWED`) — what master's
 *     hosted build traces too (storage, the JaVaFo daemon) and the one
 *     offline module the start-up traces;
 *   - total size at most `MAX_TOTAL_BYTES` (measured 143.6 MB on this
 *     branch, 135.7 MB on master; the whole-project trace was 665 MB).
 */
import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Top-level project directories that must never appear in the standalone output. */
export const FORBIDDEN_TOP_LEVEL = [
  "docs",
  "e2e",
  "offline",
  "dist-offline",
  "scripts",
  ".claude",
  ".next-offline",
  // The e2e runner's production builds (e2e/run.sh --start-server, ≈ 1 GB each).
  ".next-e2e",
  ".next-e2e-offline",
  "offline-data",
];

/**
 * The files under `src/` a hosted build traces (measured: the same set on
 * master's hosted standalone, plus `sign-in-link.ts` of the offline start-up).
 * A pattern is an exact path or a directory prefix ending in "/".
 */
export const SRC_ALLOWED = [
  "src/lib/storage/",
  "src/lib/pairing/JaVaFoDaemon.java",
  "src/lib/pairing/JaVaFoDaemon.class",
  "src/lib/offline/sign-in-link.ts",
];

/** At most this many files under `src/` in all (a second line beside the pins). */
export const MAX_SRC_FILES = 12;

/** 180 MB: ≈ 25 % above today's 143.6 MB. */
export const MAX_TOTAL_BYTES = 180 * 1000 * 1000;

function srcAllowed(rel) {
  return SRC_ALLOWED.some((p) => (p.endsWith("/") ? rel.startsWith(p) : rel === p));
}

/**
 * @param {{ path: string, size: number }[]} files paths relative to the standalone root, "/"-separated
 * @param {{ maxTotalBytes?: number }} [options]
 * @returns {{ ok: boolean, problems: string[], totalBytes: number, srcFiles: string[] }}
 */
export function evaluateStandalone(files, options = {}) {
  const maxTotalBytes = options.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const problems = [];
  const byTop = new Map();
  const srcFiles = [];
  let totalBytes = 0;
  for (const f of files) {
    totalBytes += f.size;
    const top = f.path.split("/")[0];
    if (FORBIDDEN_TOP_LEVEL.includes(top)) byTop.set(top, (byTop.get(top) ?? 0) + 1);
    if (top === "src") srcFiles.push(f.path);
  }
  for (const [top, count] of byTop) problems.push(`${top}/ holds ${count} file(s): it must not be traced into the hosted build`);
  const unpinned = srcFiles.filter((p) => !srcAllowed(p));
  if (unpinned.length > 0) {
    const shown = unpinned.slice(0, 10).join(", ");
    problems.push(`src/ holds ${unpinned.length} file(s) outside the pinned set (${shown}${unpinned.length > 10 ? ", …" : ""})`);
  }
  if (srcFiles.length > MAX_SRC_FILES) problems.push(`src/ holds ${srcFiles.length} files (at most ${MAX_SRC_FILES})`);
  if (totalBytes > maxTotalBytes) {
    problems.push(`${mb(totalBytes)} in all, above the ceiling of ${mb(maxTotalBytes)}`);
  }
  return { ok: problems.length === 0, problems, totalBytes, srcFiles };
}

export function mb(bytes) {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** Every regular file under `root` (symbolic links are listed with their own size, never followed). */
export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(abs, r);
      else out.push({ path: r, size: lstatSync(abs).size });
    }
  };
  walk(root, "");
  return out;
}

function main() {
  const root = path.resolve(process.argv[2] ?? ".next/standalone");
  let files;
  try {
    files = listFiles(root);
  } catch (error) {
    console.error(`[check-standalone] cannot read ${root}: ${error.message}`);
    return 2;
  }
  const result = evaluateStandalone(files);
  const summary = `${files.length} files, ${mb(result.totalBytes)}, ${result.srcFiles.length} under src/`;
  if (result.ok) {
    console.log(`[check-standalone] ok: ${summary}`);
    return 0;
  }
  console.error(`[check-standalone] FAILED: ${root} (${summary})`);
  for (const p of result.problems) console.error(`  - ${p}`);
  console.error(
    "  Cause is usually a file read through a path computed at run time in a traced module" +
      " (Turbopack warns \"Dynamic filesystem access\"); mark it /*turbopackIgnore: true*/ or make the path static." +
      " See docs/plans/offline-single-binary.md, findings 31 / 32.",
  );
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main();
}
