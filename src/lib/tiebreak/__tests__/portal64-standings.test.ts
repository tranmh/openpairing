/**
 * Differential test against the Portal64 oracle (docs/plans/team-leagues-diff-findings.md,
 * "Portal64 oracle", P4–P13): the final tables Portal64 computes
 * (ergebnis/anzeigeCommand/svw/Tabelle.php + tabellensortierung.php, on
 * MariaDB) for 240 random seasons and the seven Phase 1 fixtures, under five
 * sort configurations, recorded in `fixtures/real/portal64/standings.json` by
 * scripts/portal64-oracle/run.ts — against OpenPairing's `rankTeamStandings`
 * with the closest tiebreak chain (`CHAINS` in `_portal64-standings.ts`).
 *
 * `compareSeason` compares every cell of every table — match points, board
 * points, wins, matches, rank, promotion / relegation mark — under the
 * division's real settings, and explains each difference by a finding: for a
 * tie ordered by a different tiebreak definition, by checking Portal64's
 * order against its own definition restated on OpenPairing's numbers. The
 * differences are pinned cell by cell (season, team, column, both values,
 * finding) in `fixtures/real/portal64/expectations.json` (final review M6): an
 * unexplained or unlisted difference fails, and so does a listed cell that no
 * longer differs or differs otherwise — so inside a waived season every other
 * cell must still agree, and OpenPairing's own order of a waived tie group is
 * pinned.
 * No PHP, no docker: `RUN_PORTAL64_DIFF=1` re-runs the oracle
 * (`portal64-oracle-live.test.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { LeagueFixture } from "./league-fixture";
import {
  CHAINS,
  compareSeason,
  openPairingTable,
  portal64BuSo,
  SEASON_COLUMNS,
  SVW_SETTINGS,
  teamId,
  waiverDiff,
  type Cell,
  type StandingsGolden,
} from "./_portal64-standings";

const DIR = join(__dirname, "fixtures/real/portal64");
const golden = JSON.parse(readFileSync(join(DIR, "standings.json"), "utf8")) as StandingsGolden;
const expectations = JSON.parse(readFileSync(join(DIR, "expectations.json"), "utf8")) as {
  seasonWaivers: Cell[];
  waivers: Record<string, Cell[]>;
  unverifiedTieGroups: Record<
    string,
    Record<string, { finding: string; openPairingRanks: Record<string, number>; portal64Ranks: Record<string, number> }>
  >;
  phase1FixturesVsPublished: Record<string, Record<string, string[]>>;
  p8OpenPairing: { seasons: Record<string, Record<string, number>> };
  p8TitleOption: { seasons: Record<string, Record<string, number>> };
};

describe("Portal64 standings oracle: the golden", () => {
  it("holds every configuration OpenPairing is compared under, and complete tables", () => {
    expect(golden.meta.oracle).toBe("standings");
    expect(golden.configs.map((c) => c.name)).toEqual(Object.keys(CHAINS));
    expect(golden.seasons.length).toBeGreaterThanOrEqual(240);
    for (const s of golden.seasons) {
      for (const c of golden.configs) {
        expect(s.output.tables[c.name].map((r) => r[0]).sort((a, b) => a - b), `${s.id} ${c.name}`).toEqual(
          Array.from({ length: s.input.teams }, (_, i) => i + 1),
        );
      }
    }
  });

  it("P11: Portal64's Buchholz is the sum of the opponents' board points, its Sonneborn-Berger their board points × 2 / 1 / 0", () => {
    for (const s of golden.seasons) {
      const expected = portal64BuSo(s.input);
      for (const [team, v] of Object.entries(s.output.teams)) {
        const e = expected.get(Number(team));
        expect({ bu: v[1], so: v[3] }, `${s.id} team ${team}`).toEqual({ bu: e?.bu, so: e?.so });
      }
    }
  });
});

describe.each(Object.keys(CHAINS))("Portal64 standings oracle: configuration %s", (config) => {
  const verdicts = golden.seasons.map((s) => ({ id: s.id, ...compareSeason(s, config) }));

  it("every difference to OpenPairing is explained by a finding", () => {
    const unexplained = verdicts.filter((v) => v.unexplained.length > 0).map((v) => ({ id: v.id, unexplained: v.unexplained }));
    expect(unexplained).toEqual([]);
  });

  it("every differing cell is listed with both values and its finding, and every listed cell still differs so", () => {
    const actual = verdicts.flatMap((v) => v.cells).filter((c) => !SEASON_COLUMNS.includes(c.column));
    expect(waiverDiff(actual, expectations.waivers[config])).toEqual({ unlisted: [], vanished: [] });
    for (const w of expectations.waivers[config]) {
      expect(w.finding, `${w.season} team ${w.team} ${w.column}`).toMatch(/^P\d+$/);
      expect(SEASON_COLUMNS).not.toContain(w.column);
    }
  });

  it("the per-season columns (match points, wins, matches) differ exactly in the listed cells, in every configuration", () => {
    const actual = verdicts.flatMap((v) => v.cells).filter((c) => SEASON_COLUMNS.includes(c.column));
    expect(waiverDiff(actual, expectations.seasonWaivers)).toEqual({ unlisted: [], vanished: [] });
  });

  it("a tie group whose Portal64 order is not verifiable pairwise is listed, with OpenPairing's ranks of the whole group pinned", () => {
    const listed = expectations.unverifiedTieGroups[config] ?? {};
    const actual = Object.fromEntries(
      verdicts.flatMap((v) => v.groups.filter((g) => !g.verified).map((g) => [v.id, g.teams] as const)),
    );
    expect(Object.fromEntries(Object.entries(listed).map(([id, g]) => [id, Object.keys(g.openPairingRanks).map(Number)]))).toEqual(actual);
    for (const [id, g] of Object.entries(listed)) {
      const season = golden.seasons.find((s) => s.id === id)!;
      const rows = openPairingTable(season.input, CHAINS[config], SVW_SETTINGS);
      const p64 = season.output.tables[config];
      for (const [team, rank] of Object.entries(g.openPairingRanks)) {
        expect(rows.find((r) => r.teamId === teamId(Number(team)))?.rank, `${id} team ${team}`).toBe(rank);
        expect(p64.find((r) => r[0] === Number(team))?.[1], `${id} team ${team} (Portal64)`).toBe(g.portal64Ranks[team]);
      }
      expect(verdicts.find((v) => v.id === id)?.groups.find((x) => !x.verified)?.finding).toBe(g.finding);
    }
  });

  it("P8: OpenPairing's own § 15 (6) result in each residual season is pinned (Portal64's board points are compared there)", () => {
    const residual = verdicts.filter((v) => v.findings.includes("P8"));
    expect(Object.fromEntries(residual.map((v) => [v.id, v.deductions]))).toEqual(expectations.p8OpenPairing.seasons);
  });

  it("P8 with leagueDeductionTitle on (the open question of the title border): the residual seasons and OpenPairing's deductions", () => {
    const withTitle = golden.seasons
      .map((s) => ({ id: s.id, ...compareSeason(s, config, { ...SVW_SETTINGS, deductionTitle: true }) }))
      .filter((v) => v.unexplained.length > 0 || v.findings.includes("P8"));
    expect(withTitle.filter((v) => v.unexplained.length > 0)).toEqual([]);
    expect(Object.fromEntries(withTitle.map((v) => [v.id, v.deductions]))).toEqual(expectations.p8TitleOption.seasons);
  });

  it("agrees with OpenPairing on every other season exactly (every cell)", () => {
    const exact = verdicts.filter((v) => v.cells.length === 0).length;
    // At least the seasons with no penalty, withdrawal, forfeit deduction or tie.
    expect(exact).toBeGreaterThan(golden.seasons.length / 2);
  });
});

describe("Portal64 standings oracle: the Phase 1 fixtures against their published tables", () => {
  const fixtureIds = Object.keys(expectations.phase1FixturesVsPublished);

  it.each(fixtureIds)("%s: Portal64's table differs from the published one only as recorded", (id) => {
    const season = golden.seasons.find((s) => s.id === id);
    expect(season).toBeDefined();
    const [file, dir] = fixtureFile(id);
    const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures", dir, file), "utf8")) as LeagueFixture;
    for (const config of Object.keys(CHAINS)) {
      const diffs: string[] = [];
      fixture.teams.forEach((t, i) => {
        const pub = fixture.table.find((r) => r.team === t.id);
        const row = season?.output.tables[config].find((r) => r[0] === i + 1);
        const mp = season?.output.teams[i + 1][0];
        if (!pub || !row) throw new Error(`${id}: team ${t.id} missing`);
        if (pub.mp !== mp) diffs.push(`team ${i + 1} mp: published ${pub.mp}, Portal64 ${mp}`);
        if (pub.bp !== row[2]) diffs.push(`team ${i + 1} bp: published ${pub.bp}, Portal64 ${row[2]}`);
        if (pub.rank !== row[1]) diffs.push(`team ${i + 1} rank: published ${pub.rank}, Portal64 ${row[1]}`);
      });
      expect(diffs, `${id} ${config}`).toEqual(expectations.phase1FixturesVsPublished[id][config]);
    }
  });
});

function fixtureFile(id: string): [string, string] {
  const name = id.replace(/^fixture-/, "");
  for (const dir of ["real/schachbundesliga", "real/nuliga", "crafted"]) {
    const { fixtures } = JSON.parse(readFileSync(join(__dirname, "fixtures", dir, "expectations.json"), "utf8")) as { fixtures: { file: string }[] };
    if (fixtures.some((f) => f.file === `${name}.json`)) return [`${name}.json`, dir];
  }
  throw new Error(`no Phase 1 fixture ${id}`);
}
