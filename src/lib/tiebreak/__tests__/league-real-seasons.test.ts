/**
 * Real-season differential harness (docs/plans/team-leagues.md, Phase 1):
 * every finished league season under `fixtures/real/<producer>/` is replayed
 * board by board through OpenPairing's team standings (match points 2/1/0,
 * then each tiebreak chain of the fixture) and compared with the table the
 * league published (rank, match points, board points, matches played). A difference must be listed, with the rule that explains
 * it, in the chain's `knownDifferences` of the producer's `expectations.json`
 * (written up in docs/plans/team-leagues-diff-findings.md); an unlisted
 * difference — or a listed one that no longer occurs — fails.
 *
 * `fixtures/crafted/` holds hand-built seasons in the same format (forfeits,
 * byes, a withdrawn team, a tie only the Berlin count breaks) whose tables were
 * worked out by hand from the rules they name.
 *
 * Fixture only, no network: `scripts/fetch-league-fixtures.ts` refreshes the
 * real fixtures.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  diffAgainstTable,
  loadFixture,
  openPairingStandings,
  replay,
  type FixtureExpectation,
  type TableDifference,
} from "./league-fixture";

const FIXTURES = join(__dirname, "fixtures");
const SETS = [
  { dir: "real/schachbundesliga", producer: "schachbundesliga" },
  { dir: "real/nuliga", producer: "nuliga" },
  { dir: "crafted", producer: "crafted" },
] as const;

const order = (d: readonly TableDifference[]) =>
  [...d].sort((a, b) => a.team.localeCompare(b.team) || a.field.localeCompare(b.field));

for (const { dir, producer } of SETS) {
  const { fixtures } = JSON.parse(readFileSync(join(FIXTURES, dir, "expectations.json"), "utf8")) as {
    fixtures: FixtureExpectation[];
  };

  describe(`league seasons: ${dir}`, () => {
    it("has at least two fixtures", () => {
      expect(fixtures.length).toBeGreaterThanOrEqual(2);
    });

    describe.each(fixtures)("$file", (exp) => {
      const fixture = loadFixture(join(FIXTURES, dir, exp.file));

      it("is a season with a published table", () => {
        expect(fixture.producer).toBe(producer);
        expect(fixture.table.map((r) => r.team).sort()).toEqual(fixture.teams.map((t) => t.id).sort());
        expect(fixture.rounds.length).toBeGreaterThan(0);
        for (const w of exp.withdrawn ?? []) expect(fixture.teams.some((t) => t.id === w)).toBe(true);
        // The first chain is the harness's common order.
        expect(exp.chains[0].tiebreaks).toEqual(["TEAM_GAME_POINTS", { type: "TEAM_BERLIN", parameters: { allMatches: true } }]);
      });

      it("OpenPairing's match score from the boards is the published score of every match", () => {
        expect(replay(fixture, exp.withdrawn).scoreDifferences).toEqual([]);
      });

      it.each(exp.chains)("reproduces the published table with $name, except the explained known differences", (chain) => {
        // Rank, match points, board points and the matches column (`played`:
        // the matches OpenPairing's context credits a team, `teamRecords`).
        const { rows, records } = openPairingStandings(fixture, chain.tiebreaks, exp.withdrawn, {
          strikeWithdrawnBelowPercent: chain.strikeWithdrawnBelowPercent,
        });
        const known = chain.knownDifferences.map(({ team, field, published, openPairing }) => ({
          team,
          field,
          published,
          openPairing,
        }));
        expect(order(diffAgainstTable(fixture, rows, records))).toEqual(order(known));
        for (const k of chain.knownDifferences) {
          expect(k.finding, `${k.team} ${k.field}: finding`).toMatch(/^F\d+$/);
          expect(k.rule.length, `${k.team} ${k.field}: rule`).toBeGreaterThan(10);
        }
      });
    });
  });
}
