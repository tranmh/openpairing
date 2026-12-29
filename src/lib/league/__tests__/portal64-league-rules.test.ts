/**
 * The league rules against Portal64's own code (league WTO port, phase 8):
 * team lists, the late-entry window, relegation counts and the § 15 (6)
 * deduction, recorded by scripts/portal64-oracle (README there; the goldens
 * and the waivers in fixtures/real/portal64/). OpenPairing follows the SVW
 * WTO text (docs/plans/league-wto-rules.md); every case where Portal64
 * answers otherwise is listed with its category, and every category names
 * its finding (docs/plans/team-leagues-diff-findings.md, P21–P26) and the
 * WTO sentence it rests on. The test fails on an unlisted difference and on
 * a listed one that vanished.
 */
import {
  compareDeduction,
  compareRelegation,
  openPairingSquad,
  openPairingWindow,
  portal64Squad,
  readExpectations,
  readGolden,
  windowCategory,
} from "./_portal64-league-compare";
import type {
  DeductionAnswer,
  DeductionCase,
  RelegationAnswer,
  RelegationCase,
  SquadAnswer,
  SquadCase,
  WindowAnswer,
  WindowCase,
} from "./_portal64-league";

const expectations = readExpectations();

function listed(family: string): Record<string, string> {
  return Object.fromEntries(Object.entries(expectations.knownDifferences[family] ?? {}).map(([k, w]) => [k, w.category]));
}

describe("Portal64 league-rule oracle (league WTO port, phase 8)", () => {
  it("every category names a finding and a reason, and every waiver a known category with its finding", () => {
    for (const [name, c] of Object.entries(expectations.categories)) {
      expect(c.finding, name).toMatch(/^P(8|2[1-6])$/);
      expect(c.why.length, name).toBeGreaterThan(40);
    }
    for (const family of Object.values(expectations.knownDifferences)) {
      for (const [id, w] of Object.entries(family)) {
        expect(expectations.categories[w.category], `${id}: ${w.category}`).toBeDefined();
        expect(w.finding, id).toBe(expectations.categories[w.category].finding);
      }
    }
  });

  it("team lists (mannschaftFactory::isKaderKonsistent): duplicates and too few regulars agree; beyond 16 is SVW WTO § 12 (1) S. 2", () => {
    const golden = readGolden<SquadCase, SquadAnswer>("squads.json");
    const actual: Record<string, string> = {};
    for (const c of golden.cases) {
      const ours = openPairingSquad(c.input);
      const theirs = portal64Squad(c.output);
      if (ours.filter((p) => p !== "tooLong").join() !== theirs.join()) actual[c.id] = "unexplained";
      else if (ours.includes("tooLong")) actual[c.id] = "squad-too-long";
    }
    expect(golden.cases.length).toBeGreaterThanOrEqual(90);
    expect(actual).toEqual(listed("squad"));
  });

  it("the late-entry window (mannschaftFactory::isNachmeldungInTime): until the third-last round, SVW WTO § 12 (2) S. 6", () => {
    const golden = readGolden<WindowCase, WindowAnswer>("windows.json");
    const actual: Record<string, string> = {};
    for (const c of golden.cases) {
      // Portal64 refuses with fewer than three match days after now.
      expect(c.output.open, c.id).toBe(c.output.future > 2);
      if (openPairingWindow(c.input) !== c.output.open) actual[c.id] = windowCategory(c.input);
    }
    expect(golden.cases.length).toBeGreaterThanOrEqual(90);
    expect(actual).toEqual(listed("window"));
  });

  it("relegation counts (turnier::getAnzAbsteiger) against the season planner, SVW WTO § 11", () => {
    const golden = readGolden<RelegationCase, RelegationAnswer>("relegation.json");
    const actual: Record<string, string> = {};
    for (const c of golden.cases) {
      for (const [league, v] of Object.entries(compareRelegation(c.input, c.output).leagues)) {
        if (v.category !== "") actual[`${c.id}/${league}`] = v.category;
      }
    }
    expect(golden.cases.length).toBe(120);
    expect(actual).toEqual(listed("relegation"));
  });

  it("§ 15 (6) deductions (svw Tabelle checkByes / subtractPoints) against the SVW preset", () => {
    const golden = readGolden<DeductionCase, DeductionAnswer>("deductions.json");
    const actual: Record<string, string> = {};
    const waivers = expectations.knownDifferences.deduction ?? {};
    let deducting = 0;
    for (const c of golden.cases) {
      for (const [team, [theirs, ours]] of compareDeduction(c.input, c.output)) {
        if (theirs > 0 || ours > 0) deducting++;
        if (theirs !== ours) actual[`${c.id}/${team}`] = waivers[`${c.id}/${team}`]?.category ?? "unexplained";
      }
    }
    expect(golden.cases.length).toBe(140);
    expect(deducting).toBeGreaterThan(Object.keys(actual).length);
    expect(actual).toEqual(listed("deduction"));
  });
});
