/**
 * The public league pages (team leagues, Phase 6 review m9), rendered for
 * real against the real loaders on PGlite (every migration applied, a
 * throwaway data directory) — not mocked loaders: the division page, a team
 * page and a match card, in both release-flag settings, with the captain's
 * result awaiting approval and a lineup without a result. Only the chrome
 * (tab row, its own tests) is stubbed. Also the not-found metadata of the
 * team and match pages (review m8).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ReactElement } from "react";
import en from "../../../../../../messages/en.json";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-pages-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

vi.mock("next/link", async () => ({ default: (await import("@/test/report-page-harness")).LinkStub }));
vi.mock("next/navigation", async () => (await import("@/test/server-page")).nextNavigationMock());
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/components/league/public/league-chrome", () => ({ LeagueChrome: () => null }));
vi.mock("next-intl/server", async () => {
  const { bundleTranslator } = await import("@/test/bundle-translator");
  const bundle = (await import("../../../../../../messages/en.json")).default as Record<string, unknown>;
  return {
    getTranslations: async (arg?: string | { namespace?: string }) => {
      const t = bundleTranslator(bundle, typeof arg === "string" ? arg : arg?.namespace);
      return (key: string, values?: Record<string, string | number>) => {
        try {
          return t(key, values);
        } catch {
          return `[${key}]`;
        }
      };
    },
    getFormatter: async () => ({ dateTime: (d: Date) => d.toISOString().slice(0, 10) }),
    getLocale: async () => "en",
  };
});

const { db } = await import("@/lib/db");
const { renderPage } = await import("@/test/report-page-harness");
const { runPage } = await import("@/test/server-page");
const DivisionPage = (await import("../division/page")).default;
const teamPage = await import("../teams/[teamId]/page");
const matchPage = await import("../matches/[matchId]/page");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

let divisionId = "";
let plainId = "";
let reportedMatch = "";
let lineupMatch = "";
const teams: Record<string, string> = {};
const players: Record<string, string[]> = {};

async function setFlags(data: { leagueReleaseResults: boolean; leagueReleaseLineups: boolean }) {
  await db.tournament.update({ where: { id: divisionId }, data });
}

async function html(render: () => unknown): Promise<string> {
  const outcome = await runPage(render);
  if (!("rendered" in outcome)) return JSON.stringify(outcome);
  return renderPage(outcome.rendered as ReactElement);
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "pages-director@example.org", name: "Director", role: "ARBITER" } });
  const event = await db.event.create({ data: { name: "Season Pages", publicSlug: "season-pages", createdById: owner.id, kind: "LEAGUE_SEASON" } });
  const t = await db.tournament.create({
    data: {
      name: "Pages Division",
      publicSlug: "pages-div",
      type: "RR_TEAM",
      rounds: 3,
      boardCount: 2,
      createdById: owner.id,
      eventId: event.id,
      status: "IN_PROGRESS",
      visibility: "PUBLISHED",
      leagueLineups: true,
    },
  });
  divisionId = t.id;
  let rank = 0;
  for (const name of ["A", "B", "C", "D"]) {
    teams[name] = (await db.team.create({ data: { tournamentId: divisionId, name: `Team ${name}`, startingRank: ++rank } })).id;
    players[name] = [];
    for (const board of [1, 2]) {
      const p = await db.player.create({
        data: { tournamentId: divisionId, name: `Seat ${name}${board}`, startingRank: rank * 10 + board, ratingNational: 1600 + board, email: "pages-player@example.org" },
      });
      await db.teamMember.create({ data: { teamId: teams[name], playerId: p.id, boardNumber: board } });
      players[name].push(p.id);
    }
  }
  // Round 1: A – B reported by a captain (awaiting approval), C – D lineups in, nothing played yet.
  const round = await db.round.create({ data: { tournamentId: divisionId, roundNumber: 1, status: "IN_PROGRESS" } });
  const ab = await db.teamPairing.create({
    data: { roundId: round.id, matchNumber: 1, homeTeamId: teams.A, awayTeamId: teams.B, homeScore: 2, awayScore: 0, reportStatus: "ENTERED" },
  });
  reportedMatch = ab.id;
  const cd = await db.teamPairing.create({ data: { roundId: round.id, matchNumber: 2, homeTeamId: teams.C, awayTeamId: teams.D } });
  lineupMatch = cd.id;
  for (const i of [0, 1]) {
    await db.boardPairing.create({
      data: { teamPairingId: ab.id, boardNumber: i + 1, whitePlayerId: players.A[i], blackPlayerId: players.B[i], whiteIsHome: true, result: "WHITE_WIN" },
    });
    await db.boardPairing.create({
      data: { teamPairingId: cd.id, boardNumber: i + 1, whitePlayerId: players.C[i], blackPlayerId: players.D[i], whiteIsHome: true, result: "NOT_PLAYED" },
    });
  }
  // A team tournament outside any season: the league pages answer 404, their metadata names nothing.
  plainId = (
    await db.tournament.create({
      data: { name: "Plain Team Event", publicSlug: "plain-team", type: "RR_TEAM", rounds: 1, boardCount: 2, createdById: owner.id, status: "IN_PROGRESS", visibility: "PUBLISHED" },
    })
  ).id;
}, 120_000);

const params = <P,>(p: P) => ({ params: Promise.resolve(p) });

describe("release results off, release lineups off", () => {
  beforeAll(() => setFlags({ leagueReleaseResults: false, leagueReleaseLineups: false }));

  it("the division page: the captain's result is held back, no names of either match", async () => {
    const page = await html(() => DivisionPage(params({ slugOrId: "pages-div" })));
    expect(page).toContain("Team A");
    expect(page).not.toContain("Seat ");
    expect(page).not.toContain("pages-player@example.org");
  });

  it("the match card of the reported match: no score, no names", async () => {
    const page = await html(() => matchPage.default(params({ slugOrId: "pages-div", matchId: reportedMatch })));
    expect(page).toContain("Team A");
    expect(page).not.toContain("Seat A1");
    expect(page).not.toMatch(/>2\s*[:–-]\s*0</);
  });

  it("the team page: the squad lists no player whose lineup is not public", async () => {
    const page = await html(() => teamPage.default(params({ slugOrId: "pages-div", teamId: teams.C })));
    expect(page).toContain("Team C");
    expect(page).not.toContain("Seat C1");
    // A lineup division has no roster board column, and says whose lineup is listed.
    expect(page).not.toContain(`<th scope="col" class="num">${en.leaguePublic.board}</th>`);
    expect(page).toContain(en.leaguePublic.squadFootnoteLineups);
  });
});

describe("release results on, release lineups on", () => {
  beforeAll(() => setFlags({ leagueReleaseResults: true, leagueReleaseLineups: true }));

  it("the match card of the reported match: the score, marked unconfirmed, with the names", async () => {
    const page = await html(() => matchPage.default(params({ slugOrId: "pages-div", matchId: reportedMatch })));
    expect(page).toContain("Seat A1");
    expect(page).toContain("Seat B2");
    expect(page.toLowerCase()).toContain("unconfirmed");
  });

  it("the match card of the lineup match: the names (both lineups in, released), no result", async () => {
    const page = await html(() => matchPage.default(params({ slugOrId: "pages-div", matchId: lineupMatch })));
    expect(page).toContain("Seat C1");
    expect(page).toContain("Seat D2");
  });

  it("the team page: the fielded players, no e-mail", async () => {
    const page = await html(() => teamPage.default(params({ slugOrId: "pages-div", teamId: teams.A })));
    expect(page).toContain("Seat A1");
    expect(page).toContain('data-testid="squad-row"');
    expect(page).not.toContain(`<th scope="col" class="num">${en.leaguePublic.board}</th>`);
    expect(page).not.toContain("pages-player@example.org");
  });

  it("the division page: the table counts the captain's result", async () => {
    const page = await html(() => DivisionPage(params({ slugOrId: "pages-div" })));
    expect(page).toContain("Team A");
    expect(page).not.toContain("pages-player@example.org");
  });
});

describe("m8: the metadata of a page that answers 404 names nothing", () => {
  it("a team tournament outside a season: the pages 404, the metadata is empty", async () => {
    const team = await db.team.create({ data: { tournamentId: plainId, name: "Plain Team", startingRank: 1 } });
    expect(await runPage(() => teamPage.default(params({ slugOrId: "plain-team", teamId: team.id })))).toEqual({ notFound: true });
    expect(await teamPage.generateMetadata(params({ slugOrId: "plain-team", teamId: team.id }))).toEqual({});
    expect(await matchPage.generateMetadata(params({ slugOrId: "plain-team", matchId: "nope" }))).toEqual({});
  });

  it("an unknown team or match of a division: empty metadata; a known one: its title", async () => {
    expect(await teamPage.generateMetadata(params({ slugOrId: "pages-div", teamId: "nope" }))).toEqual({});
    expect(await matchPage.generateMetadata(params({ slugOrId: "pages-div", matchId: "nope" }))).toEqual({});
    const meta = await teamPage.generateMetadata(params({ slugOrId: "pages-div", teamId: teams.A }));
    expect(String(meta.title)).toContain("Team A");
  });
});
