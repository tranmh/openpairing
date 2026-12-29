/**
 * The `tournament-status/completed-at-with-status` ESLint rule
 * (../tournament-status-lint.mjs; final review, finding 3) on inline
 * snippets: a `tournament.update` / `updateMany` whose data literal writes
 * `status` writes `completedAt` in the same data (a literal `completedAt` or
 * a spread `completedAtFor(…)`), so no new writer of the status forgets the
 * completion clock. Through the repository's eslint.config.mjs: where it is
 * switched on. No source file is read: `npm run lint` holds the tree to it.
 */
import { describe, test, expect } from "vitest";
import path from "node:path";
import { ESLint, Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { tournamentStatusPlugin } from "../tournament-status-lint.mjs";

const RULE = "tournament-status/completed-at-with-status";

function lint(code: string): string[] {
  const linter = new Linter({ configType: "flat" });
  return linter
    .verify(code, [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tsParser },
        plugins: { "tournament-status": tournamentStatusPlugin },
        rules: { [RULE]: "error" },
      },
    ], "snippet.ts")
    .map((m) => m.messageId ?? m.message);
}

describe("reported", () => {
  test.each([
    ["update", `await tx.tournament.update({ where: { id }, data: { status: "IN_PROGRESS" } });`],
    ["updateMany", `await db.tournament.updateMany({ where: { id }, data: { status: next, rounds: 3 } });`],
    ["a string key", `await client.tournament.update({ where: { id }, data: { "status": "SETUP" } });`],
    ["one branch of a conditional", `await tx.tournament.update({ where: { id }, data: c ? { status: s } : { status: s, completedAt: null } });`],
    ["a status in a spread conditional", `await tx.tournament.update({ where: { id }, data: { ...(c ? { status: "IN_PROGRESS" as const } : {}), ...also } });`],
    ["a const data literal", `const data = { status: "SETUP" }; await tx.tournament.update({ where: { id }, data });`],
    ["satisfies / as", `await tx.tournament.update({ where: { id }, data: { status: "SETUP" } as const });`],
  ])("%s", (_label, code) => {
    expect(lint(code)).toEqual(["missingCompletedAt"]);
  });
});

describe("not reported", () => {
  test.each([
    ["completedAt in the same data", `await tx.tournament.update({ where: { id }, data: { status: "SETUP", completedAt: null } });`],
    ["completedAtFor spread", `await tx.tournament.update({ where: { id }, data: { status: s, ...completedAtFor(s) } });`],
    ["completedAtFor of an import", `await tx.tournament.update({ where: { id }, data: { status: s, ...completedAtFor(s, { imported: true }) } });`],
    ["both branches keep it", `await tx.tournament.update({ where: { id }, data: c ? { status: s, completedAt: null } : { status: s, ...completedAtFor(s) } });`],
    ["completedAt beside a spread status", `await tx.tournament.update({ where: { id }, data: { ...(c ? { status: "X" } : {}), completedAt: null } });`],
    ["no status", `await tx.tournament.update({ where: { id }, data: { rounds: 3 } });`],
    ["another model", `await tx.stage.update({ where: { id }, data: { status: "ACTIVE" } });`],
    ["a create (a new row has no clock)", `await tx.tournament.create({ data: { status: "COMPLETED" } });`],
    ["a status filter in where", `await tx.tournament.updateMany({ where: { status: "SETUP" }, data: { rounds: 3 } });`],
  ])("%s", (_label, code) => {
    expect(lint(code)).toEqual([]);
  });
});

describe("wiring (eslint.config.mjs)", () => {
  const eslint = new ESLint({ cwd: path.resolve(__dirname, "../../..") });
  const CODE = `declare const tx: any;\nexport const f = (id: string) => tx.tournament.update({ where: { id }, data: { status: "IN_PROGRESS" } });\n`;
  const ruleIds = async (filePath: string) =>
    (await eslint.lintText(CODE, { filePath }))[0].messages.map((m) => m.ruleId);

  test("on for production code under src/", async () => {
    expect(await ruleIds("src/lib/new-writer.ts")).toContain(RULE);
    expect(await ruleIds("src/app/api/tournaments/[id]/_actions/new.ts")).toContain(RULE);
  }, 60_000);

  test("off for tests", async () => {
    expect(await ruleIds("src/lib/__tests__/new.test.ts")).not.toContain(RULE);
  }, 60_000);
});
