/**
 * Ratchet on source-text tests (docs/plans/entropy-refactoring-round-2.md,
 * Issue 1): vitest files that read production `.ts` / `.tsx` source as text
 * instead of running it — every file vitest runs (vitest.config.ts: the whole
 * repository but `e2e/`, `node_modules`, `dist` and dot directories),
 * `*.integration.test.ts` included. Every such file is listed in
 * src/test/source-text-allowlist.json; the list may only shrink.
 *
 * - A new source-text test fails here: write a behavioural test instead
 *   (render it, call the exported function, drive the route handler).
 * - A listed file that no longer reads source fails here too: remove it from
 *   the list, so the list cannot hide a new reader later.
 *
 * What counts as reading source is decided by `sourceTextReason`
 * (src/test/source-text-detector.ts). A test that imports a local helper
 * module reading source (a non-test `.ts` / `.tsx` file under `__tests__/` or
 * `src/test/`, see `readingHelperModules`) counts as well.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { REPO_ROOT } from "../read-component-sources";
import { readingHelperModules, sourceTextReason } from "../source-text-detector";
import allowlist from "../source-text-allowlist.json";
import vitestConfig from "../../../vitest.config";

const PLAN = "docs/plans/entropy-refactoring-round-2.md (Issue 1)";
const ALLOWLIST = "src/test/source-text-allowlist.json";
const SELF = "src/test/__tests__/source-text-ratchet.test.ts";

/**
 * vitest.config.ts `test.exclude` without the integration switch; the walk
 * below implements exactly these (a test pins the two together).
 */
const VITEST_EXCLUDE = ["**/node_modules/**", "**/dist/**", ".claude/worktrees/**", "e2e/**"];
/** Directories skipped at any depth (the `node_modules` and `dist` patterns). */
const SKIPPED_DIRS = new Set(["node_modules", "dist"]);
/** Directories skipped at the repository root (the `e2e` pattern). */
const SKIPPED_ROOT_DIRS = new Set(["e2e"]);
/** vitest's default include: `*.{test,spec}.?(c|m)[jt]s?(x)` at any depth. */
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

/** A non-test module under a `__tests__/` directory or `src/test/`. */
function isHelperModule(file: string): boolean {
  return /\.tsx?$/.test(file) && (file.startsWith("src/test/") || file.split("/").includes("__tests__"));
}

/**
 * Walk the repository the way vitest collects tests. Its glob does not enter
 * dot directories (`.claude/`, `.next/`, `.git/`), which also covers the
 * `.claude/worktrees` pattern. Collects test files and helper modules.
 */
function walk(dir: string, tests: string[], helpers: Map<string, string>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const file = relative(REPO_ROOT, path).split("\\").join("/");
    if (entry.isDirectory()) {
      const skipped =
        entry.name.startsWith(".") ||
        SKIPPED_DIRS.has(entry.name) ||
        (dir === REPO_ROOT && SKIPPED_ROOT_DIRS.has(entry.name));
      if (!skipped) walk(path, tests, helpers);
    } else if (TEST_FILE.test(entry.name)) {
      tests.push(file);
    } else if (isHelperModule(file)) {
      helpers.set(file, readFileSync(path, "utf-8"));
    }
  }
}

const scanned: string[] = [];
const helperModules = new Map<string, string>();
walk(REPO_ROOT, scanned, helperModules);
const readingModules = readingHelperModules(helperModules);

const detected = scanned
  .filter((file) => file !== SELF)
  .filter(
    (file) => sourceTextReason(readFileSync(join(REPO_ROOT, file), "utf-8"), file, { readingModules }) !== null,
  )
  .sort();

describe("source-text ratchet", () => {
  it("scans every file vitest runs, outside src/ too, but not e2e/", () => {
    expect(scanned).toEqual(
      expect.arrayContaining([
        "prisma/seed/__tests__/helpers.test.ts",
        "scripts/__tests__/decode-swt.test.ts",
        "src/lib/__tests__/bcrypt-cost.test.ts",
      ]),
    );
    expect(scanned.filter((file) => file.startsWith("e2e/") || file.startsWith(".claude/"))).toEqual([]);
  });

  it("walks the tree vitest.config.ts includes", () => {
    const exclude = (vitestConfig.test?.exclude ?? []).filter((pattern) => pattern !== "**/*.integration.test.ts");
    expect(
      exclude,
      "vitest.config.ts changed which files vitest runs: update the walk in this file to match.",
    ).toEqual(VITEST_EXCLUDE);
  });

  it("the allowlist is sorted and lists no file twice", () => {
    expect(allowlist).toEqual([...new Set(allowlist)].sort());
  });

  it("every test that reads production source is allowlisted", () => {
    const listed = new Set(allowlist);
    const unlisted = detected.filter((file) => !listed.has(file));
    expect(
      unlisted,
      `These tests read production .ts/.tsx source as text. Convert them to behavioural tests ` +
        `(render, call the exported function, drive the route handler) instead — see ${PLAN}. ` +
        `Do not add them to ${ALLOWLIST}.`,
    ).toEqual([]);
  });

  it("every allowlisted file exists and still reads production source", () => {
    const found = new Set(detected);
    const stale = allowlist.filter((file) => !existsSync(join(REPO_ROOT, file)) || !found.has(file));
    expect(
      stale,
      `These files are gone or no longer read production source: remove them from ${ALLOWLIST}.`,
    ).toEqual([]);
  });
});
