/**
 * The `stage-scope/no-hand-written-slot-entrant` ESLint rule
 * (../slot-entrant-lint.mjs; docs/plans/entropy-refactoring-round-2.md,
 * Issue 5) on inline snippets: what it reports, what it leaves alone, and —
 * through the repository's eslint.config.mjs — where it is switched on.
 * No source file is read: `npm run lint` holds the tree to the rule.
 */
import { describe, test, expect } from "vitest";
import path from "node:path";
import { ESLint, Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { slotEntrantPlugin } from "../slot-entrant-lint.mjs";

const RULE = "stage-scope/no-hand-written-slot-entrant";

function lint(code: string): string[] {
  const linter = new Linter({ configType: "flat" });
  return linter
    .verify(code, [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tsParser },
        plugins: { "stage-scope": slotEntrantPlugin },
        rules: { [RULE]: "error" },
      },
    ], "snippet.ts")
    .map((m) => m.messageId ?? m.message);
}

describe("reported", () => {
  test.each([
    ["kind-directed", `const id = kind === "team" ? slot.teamId : slot.playerId;`, "kindDirected"],
    ["kind-directed, reversed branches", `const id = isIndividual ? s.playerId : s.teamId;`, "kindDirected"],
    ["kind-directed on a member object", `ids.map((x) => (team ? x.slot.teamId : x.slot.playerId));`, "kindDirected"],
    ["kind-directed with a non-null assertion", `const id = team ? e.teamId! : e.playerId!;`, "kindDirected"],
    ["coalescing", `const id = slot.playerId ?? slot.teamId;`, "coalescing"],
    ["coalescing with a fallback", `const id = slot.playerId ?? slot.teamId ?? "";`, "coalescing"],
    ["coalescing, reversed precedence", `const id = (e.teamId ?? e.playerId)!;`, "coalescing"],
    ["optional chain", `const id = row?.playerId ?? row?.teamId;`, "coalescing"],
    ["|| instead of ??", `const id = slot.playerId || slot.teamId;`, "coalescing"],
    ["|| with a fallback, reversed", `const id = slot.teamId || slot.playerId || "";`, "coalescing"],
    ["static computed members", `const id = slot["playerId"] ?? slot["teamId"];`, "coalescing"],
    ["destructured", `const { playerId, teamId } = slot; const id = playerId ?? teamId;`, "coalescing"],
    ["destructured and renamed, with ||", `const { teamId: t, playerId: p } = slot; const id = p || t;`, "coalescing"],
    ["destructured with a default", `const { playerId = null, teamId } = slot; const id = playerId ?? teamId;`, "coalescing"],
    ["destructured parameter", `const f = ({ playerId, teamId }: S) => playerId ?? teamId;`, "coalescing"],
    ["destructured, kind-directed", `function f({ playerId, teamId }: S, team: boolean) { return team ? teamId : playerId; }`, "kindDirected"],
    ["computed member by kind", `const id = slot[kind === "team" ? "teamId" : "playerId"];`, "kindDirected"],
    ["computed member by kind, reversed, optional chain", `const id = slot?.[individual ? "playerId" : "teamId"];`, "kindDirected"],
    ["the writers' spread", `const row = { ...(slot.teamId ? { teamId: slot.teamId } : { playerId: slot.playerId }) };`, "ref"],
    ["the writers' spread, player first", `const row = { ...(s.playerId ? { playerId: s.playerId } : { teamId: s.teamId }) };`, "ref"],
    ["the writers' spread, by kind", `const ref = kind === "team" ? { teamId: e.teamId } : { playerId: e.playerId };`, "ref"],
    ["the writers' spread, destructured shorthand", `const { playerId, teamId } = s; const ref = teamId ? { teamId } : { playerId };`, "ref"],
  ])("%s", (_label, code, messageId) => {
    expect(lint(code)).toEqual([messageId]);
  });
});

describe("not reported", () => {
  test.each([
    ["the helper", `const id = slotEntrantId(slot, kind) ?? "";`],
    ["two different objects", `const id = a.playerId ?? b.teamId;`],
    ["one id twice", `const id = a.playerId ?? a.playerId;`],
    ["a property built from one id", `const s = team ? { teamId: e.playerId } : { playerId: e.playerId };`],
    ["other fields", `const id = team ? slot.groupId : slot.seed;`],
    ["&& instead of ?? / ||", `const both = slot.playerId && slot.teamId;`],
    ["dynamic computed members", `const id = slot[a] ?? slot[b];`],
    ["destructured from two objects", `const { playerId } = a; const { teamId } = b; const id = playerId ?? teamId;`],
    ["plain variables of those names", `let playerId = f(); let teamId = g(); const id = playerId ?? teamId;`],
    ["a ref built from a bare entrant id", `const ref = kind === "team" ? { teamId: entrantId } : { playerId: entrantId };`],
    ["a ref of two different objects", `const ref = c ? { teamId: a.teamId } : { playerId: b.playerId };`],
    ["a ref whose key and read differ", `const ref = c ? { teamId: s.playerId } : { playerId: s.teamId };`],
    ["a computed member choosing other fields", `const v = slot[c ? "seed" : "playerId"];`],
  ])("%s", (_label, code) => {
    expect(lint(code)).toEqual([]);
  });
});

describe("wiring (eslint.config.mjs)", () => {
  const eslint = new ESLint({ cwd: path.resolve(__dirname, "../../../..") });
  const CODE = `export const f = (s: { playerId: string | null; teamId: string | null }) => s.playerId ?? s.teamId;\n`;
  const ruleIds = async (filePath: string) =>
    (await eslint.lintText(CODE, { filePath }))[0].messages.map((m) => m.ruleId);

  test("on for production code under src/", async () => {
    expect(await ruleIds("src/lib/reports/new-report.ts")).toContain(RULE);
    expect(await ruleIds("src/components/tournament/new-view.tsx")).toContain(RULE);
    expect(await ruleIds("src/app/api/tournaments/[id]/new/route.ts")).toContain(RULE);
  }, 60_000);

  test("off for the definition and for tests", async () => {
    expect(await ruleIds("src/lib/stages/slot-entrant.ts")).not.toContain(RULE);
    expect(await ruleIds("src/lib/stages/__tests__/new.test.ts")).not.toContain(RULE);
  }, 60_000);
});
