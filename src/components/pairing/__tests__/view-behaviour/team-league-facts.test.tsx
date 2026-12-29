import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Team leagues, Phase 3 review finding 12: a team tournament outside a
 * league season looks and requests exactly as before — no match facts line
 * ("no date / no venue"), no Postpone button, no fixtures request. A league
 * division (`leagueDivision`) reads its fixtures and shows the line.
 */

vi.mock("react", async (orig) => (await import("@/test/component-harness")).harnessReact(await orig()));
vi.mock("sonner", async () => (await import("./spies")).sonnerModule());
vi.mock("next/navigation", async () => (await import("./spies")).navigationModule());
vi.mock("next-intl", async () => (await import("./spies")).intlModule());

import { TeamPairingsView } from "../../team-pairings-view";
import { T, fakeApi, json, mountView } from "./fixtures";
import { resetSpies } from "./spies";
import { summary, teamRound } from "./team-data";

beforeEach(() => resetSpies());
afterEach(() => vi.unstubAllGlobals());

const FIXTURES = /\/api\/tournaments\/t1\/fixtures$/;
const facts = {
  at: "2026-10-04T12:00:00.000Z",
  dateSource: "round",
  venue: { number: 1, name: "Hall", address: null },
  venueId: "v1",
  venueSource: "homeClub",
  hostClubId: null,
  central: false,
  postponed: false,
  postponedFrom: null,
  clubRemark: null,
  directorRemark: null,
  sequence: 0,
};

async function mount(type: "RR_TEAM" | "SWISS_TEAM", leagueDivision: boolean) {
  const api = fakeApi();
  api.on("GET", `${T}/rounds/1`, json(200, teamRound(1)));
  api.on("GET", FIXTURES, json(200, { fixtures: [{ teamPairingId: "tp1", facts }], notices: [], venues: [] }));
  const v = mountView(TeamPairingsView, {
    tournamentId: "t1",
    tournamentType: type,
    totalRounds: 3,
    initialRounds: [summary(1, "PAIRED")],
    sortingDisplay: "NATIONAL_RATING",
    ...(leagueDivision ? { leagueDivision: true } : {}),
  });
  await v.settle();
  return { api, html: v.html };
}

describe("TeamPairingsView and the league match facts (review finding 12)", () => {
  for (const type of ["RR_TEAM", "SWISS_TEAM"] as const) {
    it(`${type} outside a league season: no facts line, no Postpone, no fixtures request`, async () => {
      const { api, html } = await mount(type, false);
      expect(html).toContain("Alpha");
      expect(html).not.toContain('data-testid="match-facts-line"');
      expect(html).not.toContain('data-testid="match-postpone"');
      expect(html).not.toContain("matchFacts.noDate");
      expect(api.sent("GET", FIXTURES)).toHaveLength(0);
    });
  }

  it("a league division reads its fixtures once and shows the facts line", async () => {
    const { api, html } = await mount("RR_TEAM", true);
    expect(api.sent("GET", FIXTURES)).toHaveLength(1);
    expect(html).toContain('data-testid="match-facts-line"');
    expect(html).toContain("Hall");
  });
});
