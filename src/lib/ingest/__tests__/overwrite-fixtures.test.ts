/**
 * The crafted upload sequence of the e2e api spec
 * (`e2e/tests/api/import/swt-overwrite.spec.ts`, which cannot import the
 * builders: no `@/` alias there), checked in under
 * `src/lib/parsers/swt/__tests__/fixtures/crafted/overwrite-*.swt`. This test
 * keeps each file byte-identical to its spec and pins what the planner makes
 * of the sequence. Regenerate after a spec change with
 * `UPDATE_SWT_FIXTURES=1 npx vitest run src/lib/ingest/__tests__/overwrite-fixtures.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { planSwtOverwrite } from "../overwrite-plan";
import { buildIndividual, createdState, parseIncoming, sp, type IndividualSpec } from "./swt-spec";

const CRAFTED = join(__dirname, "..", "..", "parsers", "swt", "__tests__", "fixtures", "crafted");

const alpha = sp("Alpha", { fideId: "4100001", dwz: 2100 });
const bravo = sp("Bravo", { fideId: "4100002", dwz: 2000 });
const charlie = sp("Charlie", { birth: "03.04.2001", dwz: 1900 });
const delta = sp("Delta", { dsbId: "10234", dwz: 1800 });
const echo = sp("Echo", { dwz: 1700 });
const foxtrot = sp("Foxtrot", { dwz: 1600 });
const golf = sp("Golf", { fideId: "4100007", dwz: 1950 });

const round1: IndividualSpec["rounds"][number] = {
  games: [
    { w: "Alpha", b: "Delta", r: "1-0" },
    { w: "Echo", b: "Bravo", r: "½" },
    { w: "Charlie", b: "Foxtrot", r: "0-1" },
  ],
};
const title = "Crafted overwrite blitz";

/** Round 1 played, 5 planned: the file the tournament is created from. */
const r1 = (): IndividualSpec => ({ players: [alpha, bravo, charlie, delta, echo, foxtrot], rounds: [round1], planned: 5, title });

/**
 * Round 2 paired, no result yet. Golf entered late and SwissChess sorted the
 * list again (Golf is now no. 3, everyone below moved one place); Foxtrot
 * withdrew before round 2; Echo's club was added.
 */
const r2 = (results = false): IndividualSpec => ({
  players: [alpha, bravo, golf, charlie, delta, { ...echo, club: "SC Crafted" }, { ...foxtrot, withdrawn: true }],
  rounds: [
    round1,
    {
      games: [
        { w: "Bravo", b: "Charlie", r: results ? "1-0" : "open" },
        { w: "Delta", b: "Golf", r: results ? "½" : "open" },
        { w: "Echo", b: "Alpha", r: results ? "0-1" : "open" },
      ],
    },
  ],
  planned: 5,
  title,
});

/** Two players of the file share a name and carry no id (refused, never guessed). */
const ambiguous = (): IndividualSpec => ({
  players: [alpha, bravo, charlie, delta, echo, foxtrot, sp("Echo", { dwz: 1650 })],
  rounds: [round1],
  planned: 5,
  title,
});

const FILES: Record<string, () => Uint8Array> = {
  "overwrite-r1.swt": () => buildIndividual(r1()),
  "overwrite-r2.swt": () => buildIndividual(r2()),
  "overwrite-r2-results.swt": () => buildIndividual(r2(true)),
  "overwrite-ambiguous.swt": () => buildIndividual(ambiguous()),
};

function fixture(name: string): Uint8Array {
  const bytes = FILES[name]();
  const file = join(CRAFTED, name);
  if (process.env.UPDATE_SWT_FIXTURES === "1") writeFileSync(file, bytes);
  expect(existsSync(file), `${name} is missing: generate it (see the header)`).toBe(true);
  expect(new Uint8Array(readFileSync(file)), `${name} is stale: regenerate it (see the header)`).toEqual(bytes);
  return bytes;
}

describe("crafted overwrite sequence (fixtures/crafted/overwrite-*.swt)", () => {
  it("r1 → r2: everyone kept, Golf added, Foxtrot withdrawn, round 2 added, no question for a mirror", () => {
    const here = createdState(parseIncoming(fixture("overwrite-r1.swt")));
    const plan = planSwtOverwrite(here, parseIncoming(fixture("overwrite-r2.swt")));
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusals));
    expect(plan.report.counts).toMatchObject({ kept: 6, added: 1, removed: 0, withdrawn: 1, roundsAdded: 1 });
    expect(plan.report.players.added.map((a) => a.name)).toEqual(["Golf,Crafted"]);
    expect(plan.confirmations).toEqual([]);
  });

  it("r2 → r2 with results: the results of round 2 change, nothing else", () => {
    const here = createdState(parseIncoming(fixture("overwrite-r2.swt")));
    const plan = planSwtOverwrite(here, parseIncoming(fixture("overwrite-r2-results.swt")));
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusals));
    expect(plan.report.counts).toMatchObject({ kept: 7, added: 0, removed: 0, roundsChanged: 1 });
  });

  it("the ambiguous file is refused naming both rows", () => {
    const here = createdState(parseIncoming(fixture("overwrite-r1.swt")));
    const plan = planSwtOverwrite(here, parseIncoming(fixture("overwrite-ambiguous.swt")));
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.refusals[0]).toMatchObject({ code: "SWT_OVERWRITE_AMBIGUOUS" });
  });
});
