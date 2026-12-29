/**
 * What goes into the offline binary's app archives (docs/plans/offline-single-binary.md,
 * Phase 2) — a list of what is taken, not of what is left out: Next's
 * standalone output also holds a copy of the whole project (its proxy and
 * instrumentation traces reach every file), none of which the server reads.
 *
 * - `common` (identical for every target): from the standalone output
 *   `server.js`, `package.json`, the build directory (without the trace
 *   lists `*.nft.json`), `node_modules` (without the packages below) and
 *   `public/`; from the repository, on purpose, `prisma/migrations`
 *   (`OPENPAIRING_MIGRATIONS_DIR`), `messages/` and the JaVaFo daemon (the
 *   engine looks for it at `src/lib/pairing/`, as in the Docker image); the
 *   JaVaFo jar and the licence texts.
 * - `platform`: bbpPairings for the target, the Java runtime, sharp's native
 *   package for the target.
 */

/** The standalone build directory name (`OFFLINE_DIST_DIR`, src/lib/offline/build.ts). */
export const BUILD_DIR = ".next-offline";

/** node_modules packages never shipped (dev / CLI tools; the per-platform natives go to the platform archive). */
export const NEVER_SHIPPED_PACKAGES = [
  ".bin",
  "@electric-sql/pglite-socket",
  "prisma",
  "@prisma/engines",
  "playwright",
  "playwright-core",
  "@playwright",
  "typescript",
];

/** sharp's per-platform native packages: never in `common`. */
export const SHARP_NATIVE_PREFIX = "node_modules/@img/sharp-";

/** Whether a path of the standalone output belongs to the common archive. */
export function inCommonArchive(p: string): boolean {
  if (p === "server.js" || p === "package.json") return true;
  if (p.startsWith(`${BUILD_DIR}/`)) return !p.endsWith(".nft.json") && !p.startsWith(`${BUILD_DIR}/cache/`);
  if (p.startsWith("public/")) return true;
  if (p.startsWith("node_modules/")) {
    if (p.startsWith(SHARP_NATIVE_PREFIX)) return false;
    const rest = p.slice("node_modules/".length);
    return !NEVER_SHIPPED_PACKAGES.some((pkg) => rest === pkg || rest.startsWith(`${pkg}/`));
  }
  return false;
}

/** Paths that must never be in any archive; returns the offending ones. */
export function forbiddenEntries(paths: readonly string[]): string[] {
  const rules: RegExp[] = [
    /(^|\/)\.env($|\.)/, // the checkout's environment files
    /(^|\/)admin\.yml$/, // a generated password
    /(^|\/)offline-data(\/|$)/, // a development database
    /^(docs|e2e|scripts|playwright-report|test-results|bin)\//,
    /(^|\/)__tests__\//,
    /\.(test|spec)\.[cm]?[jt]sx?$/,
    /^node_modules\/(prisma|@prisma\/engines|playwright|playwright-core|@playwright|@electric-sql\/pglite-socket)\//,
  ];
  return paths.filter((p) => {
    if (p.startsWith("src/") && p !== "src/lib/pairing/JaVaFoDaemon.java" && p !== "src/lib/pairing/JaVaFoDaemon.class") return true;
    return rules.some((r) => r.test(p));
  });
}

export interface SizedEntry {
  path: string;
  size: number;
}

/** Bytes by the first path segment (two for `node_modules/@scope`, `.next-offline/<dir>`). */
export function sizeByTopLevel(entries: readonly SizedEntry[], depth = 1): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    const segs = e.path.split("/");
    let take = depth;
    if (segs[0] === "node_modules" || segs[0] === BUILD_DIR) take = depth + (segs[1]?.startsWith("@") ? 2 : 1);
    const key = segs.slice(0, Math.min(take, segs.length - 1) || 1).join("/");
    out.set(key, (out.get(key) ?? 0) + e.size);
  }
  return new Map([...out.entries()].sort((a, b) => b[1] - a[1]));
}

/** Candidates the server could do without, with their uncompressed size (reported, not removed). */
export function avoidableItems(entries: readonly SizedEntry[]): { item: string; bytes: number; why: string }[] {
  const sum = (pred: (p: string) => boolean) => entries.filter((e) => pred(e.path)).reduce((n, e) => n + e.size, 0);
  return [
    {
      item: "source maps (*.map)",
      bytes: sum((p) => p.endsWith(".map")),
      why: "debugging only; the server never reads them",
    },
    {
      item: "PGlite extensions other than pg_trgm",
      bytes: sum((p) => /^node_modules\/@electric-sql\/pglite\/dist\/[^/]+\.tar\.gz$/.test(p) && !p.endsWith("/pg_trgm.tar.gz")),
      why: "the migrations load pg_trgm only",
    },
    {
      item: "@aws-sdk / @smithy (S3 client)",
      bytes: sum((p) => /^node_modules\/(@aws-sdk|@aws-crypto|@smithy)\//.test(p)),
      why: "storage is the filesystem mode offline; traced because the storage layer imports it",
    },
    {
      item: "tesseract.js",
      bytes: sum((p) => p.startsWith("node_modules/tesseract.js/")),
      why: "OCR of the document import; fetches its language data from the internet",
    },
    {
      item: "pg / pg-* (PostgreSQL client)",
      bytes: sum((p) => /^node_modules\/(pg|pg-[a-z-]+|pgpass|postgres-[a-z]+)\//.test(p)),
      why: "hosted database client; offline uses PGlite",
    },
  ].sort((a, b) => b.bytes - a.bytes);
}
