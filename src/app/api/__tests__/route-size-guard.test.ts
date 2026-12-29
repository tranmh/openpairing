/**
 * The API route size guard (eslint.config.mjs,
 * docs/plans/entropy-refactoring-round-2.md Issue 3): route.ts files and the
 * handler modules of their `_actions/` folders stay below 350 code lines
 * (ESLint `max-lines`, blank lines and comments skipped), unless listed with a
 * reason in route-size-exempt.json.
 * Checked through the ESLint API: synthetic sources are linted under route
 * file names, and an exempt file is linted by ESLint itself — no file's source
 * is read here.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";
import lists from "./route-size-exempt.json";

const ROOT = process.cwd();
const MAX = 350;
const LIMIT_RULE = ["error", { max: MAX, skipBlankLines: true, skipComments: true }] as const;

type ExemptEntry = { file: string; reason: string };
const exempt = lists.exempt as ExemptEntry[];

/** `count` code lines, with blank lines and comments in between that do not count. */
function source(count: number): string {
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    lines.push(`export const value${i} = ${i};`, "", `// comment ${i}`);
  }
  return `${lines.join("\n")}\n`;
}

let eslint: ESLint;
/** The project config plus the limit on every file, exempt ones included. */
let unexempted: ESLint;

beforeAll(() => {
  eslint = new ESLint({ cwd: ROOT });
  unexempted = new ESLint({
    cwd: ROOT,
    overrideConfig: { files: ["**/*.ts"], rules: { "max-lines": [...LIMIT_RULE] } },
  });
});

async function maxLinesErrors(file: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  return result.messages.filter((m) => m.ruleId === "max-lines").length;
}

/** The entries whose file is no longer over the limit (stale: remove them). */
async function staleEntries(entries: ExemptEntry[]): Promise<string[]> {
  if (entries.length === 0) return [];
  const results = await unexempted.lintFiles(entries.map((e) => path.join(ROOT, e.file)));
  return results
    .filter((r) => !r.messages.some((m) => m.ruleId === "max-lines"))
    .map((r) => path.relative(ROOT, r.filePath).split(path.sep).join("/"));
}

describe("API route size guard", () => {
  it.each([
    ["a route file", "src/app/api/tournaments/[id]/some-new-route/route.ts"],
    ["an _actions module", "src/app/api/tournaments/[id]/_actions/some-new-action.ts"],
    ["a nested _actions module", "src/app/api/tournaments/[id]/_actions/nested/some-new-action.ts"],
  ])("refuses %s over the limit", async (_kind, file) => {
    expect(await maxLinesErrors(file, source(MAX + 1))).toBe(1);
  }, 60_000);

  it.each([
    ["a route file", "src/app/api/tournaments/[id]/some-new-route/route.ts"],
    ["an _actions module", "src/app/api/tournaments/[id]/_actions/some-new-action.ts"],
  ])("allows %s at the limit (blank lines and comments not counted)", async (_kind, file) => {
    expect(await maxLinesErrors(file, source(MAX))).toBe(0);
  }, 60_000);

  it("leaves tests and other modules beside a route alone", async () => {
    expect(await maxLinesErrors("src/app/api/tournaments/[id]/__tests__/some.test.ts", source(MAX + 1))).toBe(0);
    expect(await maxLinesErrors("src/app/api/tournaments/[id]/_actions/__tests__/some.test.ts", source(MAX + 1))).toBe(
      0,
    );
  }, 60_000);

  it("has only $comment and exempt", () => {
    expect(Object.keys(lists).sort()).toEqual(["$comment", "exempt"]);
    expect(Array.isArray(lists.exempt)).toBe(true);
  });

  it("names only existing route modules, each once, with a reason", () => {
    const files = exempt.map((e) => e.file);
    expect(new Set(files).size).toBe(files.length);
    for (const entry of exempt) {
      expect(Object.keys(entry).sort(), entry.file).toEqual(["file", "reason"]);
      expect(entry.file, entry.file).toMatch(/^src\/app\/api\/(.+\/)?(route\.ts|_actions\/.+\.ts)$/);
      expect(existsSync(path.join(ROOT, entry.file)), entry.file).toBe(true);
      expect(entry.reason.trim().length, entry.file).toBeGreaterThan(20);
    }
  });

  it("exempts the listed files from the limit", async () => {
    for (const entry of exempt) {
      expect(await maxLinesErrors(entry.file, source(MAX + 1)), entry.file).toBe(0);
    }
  }, 60_000);

  it("keeps no stale entry: every exempt file is still over the limit", async () => {
    expect(await staleEntries(exempt)).toEqual([]);
  }, 120_000);

  it("would report an exempt file that is no longer over the limit", async () => {
    const short = "src/app/api/health/route.ts";
    expect(await staleEntries([{ file: short, reason: "a short file listed by mistake" }])).toEqual([short]);
  }, 60_000);
});
