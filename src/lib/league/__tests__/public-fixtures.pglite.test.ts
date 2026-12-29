/**
 * The public fixtures surfaces of a league season (Phase 3 review findings
 * 8, 16, 17) on a real Prisma client over PGlite:
 * - the director's note never leaves the dashboard: absent from the club's
 *   fixtures.json and from both calendar feeds; the club remark is published;
 * - the calendar feeds vary by cookie and language; a club feed links the
 *   division by its web address;
 * - a season without a published division, or a club without a team in one,
 *   is not public (404).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-league-public-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const clubJson = await import("@/app/api/public/events/[slug]/clubs/[clubId]/fixtures.json/route");
const clubIcal = await import("@/app/api/public/events/[slug]/clubs/[clubId]/ical/route");
const teamIcal = await import("@/app/api/public/tournaments/[slugOrId]/teams/[teamId]/ical/route");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const get = (query = "") => new Request(`http://localhost/x${query}`);
let clubId = "";
let outsiderClubId = "";
let homeTeamId = "";
let ownerId = "";

beforeAll(async () => {
  ownerId = (await db.user.create({ data: { email: "o@league.test", name: "Owner", role: "ADMIN" } })).id;
  const season = await db.event.create({ data: { name: "Season", publicSlug: "season-pub", createdById: ownerId, kind: "LEAGUE_SEASON" } });
  const division = await db.tournament.create({
    data: { name: "Division", publicSlug: "division-pub", type: "RR_TEAM", rounds: 1, boardCount: 1, createdById: ownerId, eventId: season.id },
  });
  clubId = (await db.leagueClub.create({ data: { name: "Club", createdById: ownerId } })).id;
  outsiderClubId = (await db.leagueClub.create({ data: { name: "Outsider", createdById: ownerId } })).id;
  homeTeamId = (await db.team.create({ data: { tournamentId: division.id, name: "Club 1", startingRank: 1, leagueClubId: clubId } })).id;
  const away = await db.team.create({ data: { tournamentId: division.id, name: "Guests", startingRank: 2 } });
  const round = await db.round.create({ data: { tournamentId: division.id, roundNumber: 1, status: "PAIRED" } });
  await db.teamPairing.create({
    data: {
      roundId: round.id,
      matchNumber: 1,
      homeTeamId,
      awayTeamId: away.id,
      scheduledAt: new Date("2026-10-04T12:00:00Z"),
      venueName: "Hall",
      clubRemark: "Parking behind the hall",
      directorRemark: "SECRET: fine pending",
    },
  });
  // A season whose only division is a draft: not public.
  const hidden = await db.event.create({ data: { name: "Hidden", publicSlug: "season-hidden", createdById: ownerId, kind: "LEAGUE_SEASON" } });
  const draft = await db.tournament.create({
    data: { name: "Draft", publicSlug: "division-draft", type: "RR_TEAM", rounds: 1, createdById: ownerId, eventId: hidden.id, visibility: "DRAFT" },
  });
  await db.team.create({ data: { tournamentId: draft.id, name: "Club 2", startingRank: 1, leagueClubId: clubId } });
}, 120_000);

const status = async (p: Promise<Response>) => {
  try {
    return (await p).status;
  } catch (err) {
    // `notFound()` is Next's control-flow error; the framework answers 404.
    if (String((err as { digest?: string }).digest ?? "").includes("404")) return 404;
    throw err;
  }
};

describe("public fixtures (review findings 8, 16, 17)", () => {
  it("fixtures.json publishes the club remark, never the director's note", async () => {
    const res = await clubJson.GET(get(), { params: Promise.resolve({ slug: "season-pub", clubId }) });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("Parking behind the hall");
    expect(text).not.toContain("SECRET");
    const body = JSON.parse(text);
    expect(body.fixtures).toHaveLength(1);
    expect(body.fixtures[0].facts.directorRemark).toBeNull();
  });

  it("the club and team calendars carry no director's note, vary by cookie and language, link by web address", async () => {
    const club = await clubIcal.GET(get(), { params: Promise.resolve({ slug: "season-pub", clubId }) });
    const team = await teamIcal.GET(get(), { params: Promise.resolve({ slugOrId: "division-pub", teamId: homeTeamId }) });
    for (const res of [club, team]) {
      expect(res.status).toBe(200);
      expect(res.headers.get("vary")).toContain("Cookie");
      expect(res.headers.get("vary")).toContain("Accept-Language");
      const ics = await res.text();
      expect(ics).toContain("BEGIN:VEVENT");
      expect(ics).not.toContain("SECRET");
      expect(ics.replace(/\r\n /g, "")).toContain("/public/tournaments/division-pub/pairings?round=1");
    }
  });

  it("a season without a published division, or a club without a team in one, is not public", async () => {
    expect(await status(clubJson.GET(get(), { params: Promise.resolve({ slug: "season-hidden", clubId }) }))).toBe(404);
    expect(await status(clubIcal.GET(get(), { params: Promise.resolve({ slug: "season-hidden", clubId }) }))).toBe(404);
    expect(await status(clubJson.GET(get(), { params: Promise.resolve({ slug: "season-pub", clubId: outsiderClubId }) }))).toBe(404);
  });
});
