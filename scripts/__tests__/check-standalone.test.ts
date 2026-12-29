/**
 * The hosted build guard (scripts/check-standalone.mjs, finding 32): what a
 * clean hosted `.next/standalone` looks like passes; the shapes of the
 * whole-project trace of finding 31 fail.
 */
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  evaluateStandalone,
  FORBIDDEN_TOP_LEVEL,
  listFiles,
  MAX_SRC_FILES,
  MAX_TOTAL_BYTES,
  mb,
} from "../check-standalone.mjs";

const clean = [
  { path: "server.js", size: 7_000 },
  { path: "package.json", size: 4_000 },
  { path: ".next/server/app/page.js", size: 90_000_000 },
  { path: "node_modules/next/dist/server/next.js", size: 40_000_000 },
  { path: "prisma/migrations/20250101000000_init/migration.sql", size: 5_000 },
  { path: "src/lib/storage/index.ts", size: 3_000 },
  { path: "src/lib/storage/s3.ts", size: 3_000 },
  { path: "src/lib/pairing/JaVaFoDaemon.java", size: 3_000 },
  { path: "src/lib/offline/sign-in-link.ts", size: 2_000 },
  // Legitimately traced in a developer's checkout; kept out of the image by .dockerignore.
  { path: ".env", size: 500 },
  { path: "admin.yml", size: 100 },
];

describe("evaluateStandalone", () => {
  it("passes a clean hosted build", () => {
    const r = evaluateStandalone(clean);
    expect(r).toMatchObject({ ok: true, problems: [] });
    expect(r.srcFiles).toHaveLength(4);
  });

  it.each(FORBIDDEN_TOP_LEVEL)("fails when %s/ was traced", (top) => {
    const r = evaluateStandalone([...clean, { path: `${top}/a`, size: 1 }, { path: `${top}/b/c`, size: 1 }]);
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual([`${top}/ holds 2 file(s): it must not be traced into the hosted build`]);
  });

  it("does not mistake a nested directory of the same name for the project's", () => {
    expect(evaluateStandalone([...clean, { path: "node_modules/foo/docs/readme.md", size: 1 }]).ok).toBe(true);
  });

  it("fails on a src/ file outside the pinned set (the whole-project trace)", () => {
    const r = evaluateStandalone([...clean, { path: "src/app/page.tsx", size: 1 }, { path: "src/lib/db.ts", size: 1 }]);
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toBe("src/ holds 2 file(s) outside the pinned set (src/app/page.tsx, src/lib/db.ts)");
  });

  it("fails on more src/ files than the cap even inside the pinned directory", () => {
    const many = Array.from({ length: MAX_SRC_FILES + 1 }, (_, i) => ({ path: `src/lib/storage/f${i}.ts`, size: 1 }));
    const r = evaluateStandalone([...clean.filter((f) => !f.path.startsWith("src/")), ...many]);
    expect(r.problems).toEqual([`src/ holds ${MAX_SRC_FILES + 1} files (at most ${MAX_SRC_FILES})`]);
  });

  it("fails above the size ceiling", () => {
    const r = evaluateStandalone([...clean, { path: ".next/server/chunks/huge.js", size: MAX_TOTAL_BYTES }]);
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual([expect.stringMatching(/above the ceiling of 180\.0 MB$/)]);
    expect(evaluateStandalone(clean, { maxTotalBytes: 1 }).ok).toBe(false);
  });

  it("lists every problem at once", () => {
    const r = evaluateStandalone([...clean, { path: "docs/x.md", size: 1 }, { path: "e2e/y.ts", size: 1 }, { path: "src/z.ts", size: 1 }]);
    expect(r.problems).toHaveLength(3);
  });
});

describe("listFiles", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "check-standalone-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("lists regular files with their sizes, relative and /-separated; links are not followed", () => {
    mkdirSync(path.join(dir, "a", "b"), { recursive: true });
    writeFileSync(path.join(dir, "a", "b", "c.txt"), "12345");
    writeFileSync(path.join(dir, "top.js"), "1");
    symlinkSync(path.join(dir, "a"), path.join(dir, "link"));
    const files = listFiles(dir).sort((x: { path: string }, y: { path: string }) => x.path.localeCompare(y.path));
    expect(files.map((f: { path: string }) => f.path)).toEqual(["a/b/c.txt", "link", "top.js"]);
    expect(files[0].size).toBe(5);
  });
});

it("mb formats decimal megabytes", () => {
  expect(mb(143_589_159)).toBe("143.6 MB");
});
