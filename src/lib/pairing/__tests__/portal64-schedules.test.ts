/**
 * Differential test against the Portal64 oracle (docs/plans/team-leagues-diff-findings.md,
 * "Portal64 oracle", P1–P3): Portal64's pairing tables (pairing.php, every
 * pairing-mode bit flag pairing.php computes — no mode that reads a table
 * written out in pairing.php, final review B4 — 3–20 teams; recorded in
 * `fixtures/real/portal64/schedules.json` by scripts/portal64-oracle/run.ts)
 * against OpenPairing's Berger team schedule.
 *
 * Each mode's relation to OpenPairing's schedule is pinned per team count in
 * `fixtures/real/portal64/expectations.json` with the finding that explains
 * it; a relation that changes — towards or away from OpenPairing — fails.
 * No PHP, no docker: the goldens are recorded (`RUN_PORTAL64_DIFF=1` re-runs
 * the oracle, `portal64-oracle-live.test.ts` in src/lib/tiebreak).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classify,
  invariantViolations,
  longestHomeAwayRun,
  openPairingSchedule,
  portal64Schedule,
  type ScheduleCase,
} from "./_portal64-schedules";

const DIR = join(__dirname, "fixtures/real/portal64");
const golden = JSON.parse(readFileSync(join(DIR, "schedules.json"), "utf8")) as { meta: Record<string, unknown>; cases: ScheduleCase[] };
const expectations = JSON.parse(readFileSync(join(DIR, "expectations.json"), "utf8")) as {
  modes: Record<string, { name: string; finding: string; classes: Record<string, number[]>; longestRunAtLeast3: number[] }>;
  invariantViolations: Record<string, { finding: string; violations: string[] }>;
};

const byMode = new Map<number, ScheduleCase[]>();
for (const c of golden.cases) byMode.set(c.input.mode, [...(byMode.get(c.input.mode) ?? []), c]);

describe("Portal64 pairing tables (pairing.php) vs OpenPairing's Berger schedule", () => {
  it("covers every mode the expectations name, and only those", () => {
    expect([...byMode.keys()].map(String).sort()).toEqual(Object.keys(expectations.modes).sort());
    expect(golden.meta.oracle).toBe("pairing");
  });

  it("OpenPairing's schedule keeps the invariants and never gives a team three home or away matches in a row (3–20 teams, one and two cycles)", () => {
    for (let n = 3; n <= 20; n++) {
      for (const mode of [0, 4]) {
        const s = openPairingSchedule(n, mode);
        expect(invariantViolations(s, n, mode ? 2 : 1), `${n} teams, mode ${mode}`).toEqual([]);
        expect(longestHomeAwayRun(s, n), `${n} teams, mode ${mode}`).toBeLessThan(3);
      }
    }
  });

  describe.each([...byMode.entries()])("mode %i", (mode, cases) => {
    const exp = expectations.modes[String(mode)];

    it(`relates to OpenPairing's schedule as recorded (${exp?.name})`, () => {
      expect(exp.finding).toMatch(/^P\d+$/);
      const actual: Record<string, number[]> = {};
      for (const c of cases) {
        const cls = classify(portal64Schedule(c), openPairingSchedule(c.input.teams, mode));
        (actual[cls] ??= []).push(c.input.teams);
      }
      expect(actual).toEqual(exp.classes);
    });

    it("keeps the round robin invariants, except the recorded ones", () => {
      for (const c of cases) {
        const v = invariantViolations(portal64Schedule(c), c.input.teams, mode & 4 ? 2 : 1);
        expect(v, c.id).toEqual(expectations.invariantViolations[c.id]?.violations ?? []);
      }
    });

    it("gives a team three home (or away) matches in a row only where recorded", () => {
      const actual = cases.filter((c) => longestHomeAwayRun(portal64Schedule(c), c.input.teams) >= 3).map((c) => c.input.teams);
      expect(actual).toEqual(exp.longestRunAtLeast3);
    });
  });

  it("P1: the standard table is OpenPairing's Berger table, round by round and home / away, for 3–20 teams", () => {
    for (const c of byMode.get(0) ?? []) {
      expect(portal64Schedule(c), c.id).toEqual(openPairingSchedule(c.input.teams, 0));
    }
  });

  // Phase 3 (docs/plans/team-leagues.md): the modes that are a parameter of
  // the Berger generator are compared exactly, as the standard table is.
  it.each([1, 2, 3, 36, 38, 64, 65])(
    "P3: mode %i is OpenPairing's schedule under its options, round by round and home / away, for 3–20 teams",
    (mode) => {
      const cases = byMode.get(mode) ?? [];
      expect(cases.map((c) => c.input.teams)).toEqual(Array.from({ length: 18 }, (_, i) => i + 3));
      expect(expectations.modes[String(mode)].classes).toEqual({ identical: cases.map((c) => c.input.teams) });
      for (const c of cases) {
        expect(portal64Schedule(c), c.id).toEqual(openPairingSchedule(c.input.teams, mode));
      }
    },
  );

  it("the schedule options keep the round robin invariants (3–20 teams); a mirrored return leg never gives a team three home or away matches in a row", () => {
    for (let n = 3; n <= 20; n++) {
      for (const mode of [1, 2, 3, 36, 38, 64, 65, 5, 6, 7, 37]) {
        expect(invariantViolations(openPairingSchedule(n, mode), n, mode & 4 ? 2 : 1), `${n} teams, mode ${mode}`).toEqual([]);
      }
      expect(longestHomeAwayRun(openPairingSchedule(n, 36), n), `${n} teams`).toBeLessThan(3);
      expect(longestHomeAwayRun(openPairingSchedule(n, 37), n), `${n} teams`).toBeLessThan(3);
    }
  });

  it("P2: the plain double round robin is OpenPairing's without the C.05 reversal of the first cycle's last two rounds", () => {
    for (const c of byMode.get(4) ?? []) {
      const op = openPairingSchedule(c.input.teams, 4);
      const half = op.length / 2;
      // Undo OpenPairing's swap of the first cycle's last two rounds (FIDE C.05 Annex 1).
      const undone = [...op];
      [undone[half - 2], undone[half - 1]] = [undone[half - 1], undone[half - 2]];
      expect(portal64Schedule(c), c.id).toEqual(undone);
    }
  });
});
