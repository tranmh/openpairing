/**
 * Differential test against the Portal64 oracle (docs/plans/team-leagues-diff-findings.md,
 * "Portal64 oracle", P14): the promotion / relegation marks of Portal64's
 * `tabellenmarker::mark` (tables of 4–16 teams, shared ranks at the borders,
 * whole and half promotion / relegation counts), recorded in
 * `fixtures/real/portal64/zones.json` by scripts/portal64-oracle/run.ts.
 *
 * Its OpenPairing counterpart is `divisionZones` in src/lib/league/zones.ts
 * (Phase 2; play-off places Phase 2b):
 *   - whole counts: the same marks, a shared rank across a border =
 *     Portal64's play-off mark ("…Stichkampf") = `undecided: true`;
 *   - half counts (Portal64: "1.5 relegated" = one relegated, one play-off
 *     place; P14): the whole places plus `promotionPlayoff` /
 *     `relegationPlayoff` — the play-off place (`playoff: true`) and a border
 *     tie both read as Portal64's play-off mark; every table the same.
 */
import { describe, expect, it } from "vitest";
import { divisionZones, type ZoneMark } from "@/lib/league/zones";
import zonesGolden from "./fixtures/real/portal64/zones.json";

interface ZoneCase {
  id: string;
  input: { groups: number[]; up: number; down: number };
  output: { marks: string[] };
}

const golden = zonesGolden as unknown as { meta: Record<string, unknown>; cases: ZoneCase[] };

/** Portal64's mark in OpenPairing's terms. */
const PORTAL64_MARK: Record<string, string> = {
  "": "-",
  aufsteiger: "PROMOTION",
  aufstiegStichkampf: "PROMOTION?",
  absteiger: "RELEGATION",
  abstiegStichkampf: "RELEGATION?",
};
// A play-off place (the PLAYOFF marker) and a shared rank across a border are
// both Portal64's "…Stichkampf".
const opMark = (m: ZoneMark) => (m.zone === null ? "-" : `${m.zone}${m.undecided || m.playoff ? "?" : ""}`);

/** The rows of a table with shared ranks: `groups` = the size of each rank group, top down. */
function rows(groups: readonly number[]): { rank: number }[] {
  const out: { rank: number }[] = [];
  for (const size of groups) {
    const rank = out.length + 1;
    for (let i = 0; i < size; i++) out.push({ rank });
  }
  return out;
}

const whole = (c: ZoneCase) => Number.isInteger(c.input.up) && Number.isInteger(c.input.down);

describe("Portal64 promotion / relegation marks (tabellenmarker::mark)", () => {
  it("the golden: one known mark per row, play-off marks only at a border tie or a half count", () => {
    expect(golden.meta.oracle).toBe("marker");
    expect(golden.cases.length).toBeGreaterThan(800);
    for (const c of golden.cases) {
      const n = c.input.groups.reduce((a, b) => a + b, 0);
      expect(c.output.marks, c.id).toHaveLength(n);
      for (const m of c.output.marks) expect(Object.keys(PORTAL64_MARK), c.id).toContain(m);
      const playOff = c.output.marks.some((m) => m.endsWith("Stichkampf"));
      const borderTie = c.input.groups.some((g) => g > 1);
      if (playOff) expect(borderTie || !whole(c), c.id).toBe(true);
    }
    expect(golden.cases.filter(whole).length).toBeGreaterThan(250);
    expect(golden.cases.filter((c) => !whole(c)).length).toBeGreaterThan(250);
  });

  // A static import (final review): a missing or renamed zones module fails
  // the file instead of turning the comparison into a green todo.
  it("whole counts: divisionZones marks every table as Portal64 does (a border tie = undecided)", () => {
    for (const c of golden.cases.filter(whole)) {
      const op = divisionZones(rows(c.input.groups), { promotionSlots: c.input.up, relegationSlots: c.input.down }).map(opMark);
      expect(op, c.id).toEqual(c.output.marks.map((m) => PORTAL64_MARK[m]));
    }
  });

  it("P14 half counts: a \".5\" count is the whole places plus a play-off place (promotionPlayoff / relegationPlayoff) — the same marks as Portal64", () => {
    for (const c of golden.cases.filter((x) => !whole(x))) {
      const op = divisionZones(rows(c.input.groups), {
        promotionSlots: Math.floor(c.input.up),
        relegationSlots: Math.floor(c.input.down),
        promotionPlayoff: !Number.isInteger(c.input.up),
        relegationPlayoff: !Number.isInteger(c.input.down),
      }).map(opMark);
      expect(op, c.id).toEqual(c.output.marks.map((m) => PORTAL64_MARK[m]));
    }
  });
});
