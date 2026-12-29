/**
 * The round-creating transaction guard (eslint.config.mjs,
 * docs/plans/entropy-refactoring-round-2.md Issue 2): a `$transaction` call in
 * src/lib/pairing/round-generation/*.ts is an error outside persist-round.ts
 * and the exempt files of transaction-guard.json — a call, `.bind` or any
 * other member access of `$transaction`.
 * Checked through the ESLint API on a snippet linted under each file name —
 * no file's source is read.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";
import lists from "../transaction-guard.json";

const ROOT = process.cwd();
const DIR = "src/lib/pairing/round-generation";
const SNIPPET = 'import { db } from "@/lib/db";\nexport const run = () => db.$transaction(async () => 1);\n';
const GUARD = /persistGeneratedRound/;

let eslint: ESLint;

beforeAll(() => {
  eslint = new ESLint({ cwd: ROOT });
});

async function guardMessages(file: string, code = SNIPPET): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  return result.messages.filter((m) => m.ruleId === "no-restricted-syntax").map((m) => m.message);
}

describe("round-creating transaction guard", () => {
  it("refuses a $transaction in a generator file that is not listed", async () => {
    const messages = await guardMessages(`${DIR}/some-new-generator.ts`);
    expect(messages.some((m) => GUARD.test(m))).toBe(true);
  }, 60_000);

  it.each([
    ["bound", 'import { db } from "@/lib/db";\nexport const run = db.$transaction.bind(db);\n'],
    ["aliased", 'import { db } from "@/lib/db";\nconst open = db.$transaction;\nexport const run = () => open(async () => 1);\n'],
    ["computed", 'import { db } from "@/lib/db";\nexport const run = () => db["$transaction"](async () => 1);\n'],
  ])("refuses a %s $transaction too, not only a direct call", async (_kind, code) => {
    const messages = await guardMessages(`${DIR}/some-new-generator.ts`, code);
    expect(messages.some((m) => GUARD.test(m))).toBe(true);
  }, 60_000);

  it("keeps the tournament-type selectors in the guarded files (flat config replaces options)", async () => {
    const messages = await guardMessages(`${DIR}/some-new-generator.ts`, 'export const f = (x: string) => x === "SWISS";\n');
    expect(messages).toEqual([expect.stringContaining("@/lib/tournament-types")]);
  }, 60_000);

  it("allows it in persist-round.ts and the exempt files", async () => {
    const allowed = [`${DIR}/persist-round.ts`, ...Object.keys(lists.exempt)];
    for (const file of allowed) {
      expect(await guardMessages(file), file).toEqual([]);
    }
  }, 60_000);

  it("names only existing files of the directory, each once, the exempt ones with a reason", () => {
    const files = Object.keys(lists.exempt);
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) {
      expect(path.dirname(file), file).toBe(DIR);
      expect(existsSync(path.join(ROOT, file)), file).toBe(true);
    }
    for (const [file, why] of Object.entries(lists.exempt)) expect(why.length, file).toBeGreaterThan(20);
  });

  it("has no pending list: every generator persists through persistGeneratedRound", () => {
    expect(Object.keys(lists).sort()).toEqual(["$comment", "exempt"]);
  });
});
