/**
 * The Portal64 standings comparison is per cell (final review M6): a
 * regression of OpenPairing inside a season that already has waivers must
 * still fail. These tests break OpenPairing's ranking on purpose (a wrapper
 * around `rankTeamStandings`) and check that the comparison in
 * `portal64-standings.test.ts` — `compareSeason` against the listed waivers
 * of `fixtures/real/portal64/expectations.json` — reports it. Under the
 * former per-season waivers both regressions below passed (the season's
 * finding stayed the same).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TeamStandingsRow } from "../team-types";
import { compareSeason, SEASON_COLUMNS, teamId, waiverDiff, type Cell, type StandingsGolden } from "./_portal64-standings";

const hook = vi.hoisted(() => ({ current: null as null | ((rows: TeamStandingsRow[]) => TeamStandingsRow[]) }));
vi.mock("../team-ranking", async (importOriginal) => {
  const m = await importOriginal<typeof import("../team-ranking")>();
  return {
    ...m,
    rankTeamStandings: (...args: Parameters<typeof m.rankTeamStandings>) => {
      const r = m.rankTeamStandings(...args);
      return hook.current ? { ...r, rows: hook.current(r.rows) } : r;
    },
  };
});

const DIR = join(__dirname, "fixtures/real/portal64");
const golden = JSON.parse(readFileSync(join(DIR, "standings.json"), "utf8")) as StandingsGolden;
const expectations = JSON.parse(readFileSync(join(DIR, "expectations.json"), "utf8")) as {
  seasonWaivers: Cell[];
  waivers: Record<string, Cell[]>;
};

/** What the comparison reports for one season and configuration (nothing = it passes). */
function problems(seasonId: string, config: string): { unexplained: string[]; unlisted: Cell[]; vanished: Cell[] } {
  const entry = golden.seasons.find((s) => s.id === seasonId);
  if (!entry) throw new Error(`no season ${seasonId}`);
  const v = compareSeason(entry, config);
  const listed = [...expectations.seasonWaivers, ...expectations.waivers[config]].filter((c) => c.season === seasonId);
  return { unexplained: v.unexplained, ...waiverDiff(v.cells, listed) };
}

/** OpenPairing's ranks of `teams` replaced by `ranks` (same order). */
const withRanks = (teams: number[], ranks: number[]) => (rows: TeamStandingsRow[]) =>
  rows.map((r) => {
    const i = teams.findIndex((t) => teamId(t) === r.teamId);
    return i < 0 ? r : { ...r, rank: ranks[i] };
  });

const passes = { unexplained: [], unlisted: [], vanished: [] };

afterEach(() => {
  hook.current = null;
});

describe("Portal64 standings: a regression inside a waived season fails", () => {
  it("the seasons used here pass untouched, and carry waivers", () => {
    expect(problems("random-016", "mp-bp-so")).toEqual(passes);
    expect(problems("random-134", "mp-bp-bw")).toEqual(passes);
    expect(expectations.waivers["mp-bp-so"].some((c) => c.season === "random-016" && c.column === "rank")).toBe(true);
    expect(expectations.waivers["mp-bp-bw"].some((c) => c.season === "random-134" && c.unverified)).toBe(true);
    expect(SEASON_COLUMNS).not.toContain("rank");
  });

  it("OpenPairing sharing a rank inside a waived (P11) tie group", () => {
    // random-016, mp-bp-so: teams 1 and 3 are level on MP and BP; Portal64's
    // "So" and TEAM_SONNEBORN_BERGER order them differently (P11). A
    // tiebreak that stops separating them still differs from Portal64 the
    // same way per season — but not per cell.
    const rows = compareSeason(golden.seasons.find((s) => s.id === "random-016")!, "mp-bp-so");
    const group = rows.groups.find((g) => g.teams.join() === "1,3");
    expect(group?.finding).toBe("P11");
    hook.current = (r) => {
      const rank = Math.min(...r.filter((x) => x.teamId === teamId(1) || x.teamId === teamId(3)).map((x) => x.rank));
      return withRanks([1, 3], [rank, rank])(r);
    };
    const p = problems("random-016", "mp-bp-so");
    expect(p.unexplained).toEqual([]);
    expect(p.unlisted.length + p.vanished.length).toBeGreaterThan(0);
  });

  it("OpenPairing reordering the unverified three-team group (P9, random-134)", () => {
    // OpenPairing: team 8 sixth, 7 seventh, 4 eighth. Rotated: 7, 4, 8.
    hook.current = withRanks([4, 7, 8], [7, 6, 8]);
    const p = problems("random-134", "mp-bp-bw");
    expect(p.unexplained).toEqual([]);
    expect(p.unlisted.length + p.vanished.length).toBeGreaterThan(0);
  });
});
