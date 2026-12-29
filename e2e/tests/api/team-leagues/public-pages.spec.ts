import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { createEvent } from "../../../helpers/events";
import { uniqueId } from "../../../helpers/unique-id";

/**
 * Team leagues, Phase 6 (docs/plans/team-leagues.md): the public league
 * surfaces. A season with two published divisions (Oberliga above
 * Landesliga: one relegated, one promoted), a DRAFT division and a team
 * round robin outside any league; the director enters results (the
 * Oberliga played out, the Landesliga's round 1). Then every public JSON
 * route — division, statistics, match card, team page, Ligenplan, season
 * statistics, club — answers with its shape and the short shared cache;
 * the release of captain results is covered by end-to-end.spec.ts (the
 * results here are the director's); nothing private reaches any public
 * answer (players seeded with e-mail, birth date and identity keys, a
 * club with contact data, a director's note, a staff remark); a
 * tournament that is not a published league division answers 404, and so
 * do unknown or foreign ids; the DRAFT division is absent from the
 * Ligenplan; the HTML pages answer 200 with their test ids.
 */

const CACHE = "public, s-maxage=60, stale-while-revalidate=300";
/** The Landesliga's match days, all after "now" (2026-12) except round 1 is played anyway. */
const DAYS = ["2027-01-10T13:00:00.000Z", "2027-02-14T13:00:00.000Z", "2027-03-14T13:00:00.000Z"];

/** Keys that never appear in a public answer (players, clubs, matches). */
const FORBIDDEN_KEYS = new Set([
  "email",
  "birthDate",
  "birthYear",
  "fideId",
  "nationalId",
  "pkz",
  "dwzIndex",
  "contactName",
  "contactEmail",
  "contactPhone",
  "squadSnapshot",
  "staffRemark",
  "claimCode",
  "passwordHash",
  // Review m9: the club number and the account link never leave the server either.
  "zps",
  "userId",
]);

/** The forbidden keys found in a JSON value (with their paths), and every non-null `directorRemark`. */
function privacyLeaks(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => privacyLeaks(v, `${path}[${i}]`));
  if (value === null || typeof value !== "object") return [];
  const leaks: string[] = [];
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) leaks.push(`${path}.${key}`);
    if (key === "directorRemark" && v !== null) leaks.push(`${path}.${key}=${String(v)}`);
    leaks.push(...privacyLeaks(v, `${path}.${key}`));
  }
  return leaks;
}

interface Division {
  id: string;
  slug: string;
  name: string;
  /** In creation order = starting rank = strength (the first wins every match). */
  teams: { id: string; name: string }[];
  players: { id: string; claimCode?: string | null }[];
}

interface Secrets {
  uid: string;
  emails: string[];
  identities: string[];
  staffRemarks: string[];
}

/** A four-team, one-board team round robin of the season (three rounds); players with private data. */
async function division(
  driver: TournamentDriver,
  name: string,
  fields: Record<string, unknown>,
  secrets: Secrets,
): Promise<Division> {
  const t = await driver.createTournament({
    ...new TournamentBuilder().rrTeam(1).withRounds(3).published().build(),
    name,
    pairingsAccordingTo: "MATCH_POINTS_2_1_0",
    ...fields,
  });
  expect(t.id, JSON.stringify(t)).toBeTruthy();
  const tag = name.split(" ")[0];
  const players: Division["players"] = [];
  for (let i = 1; i <= 4; i++) {
    const n = `${secrets.uid}-${tag}-${i}`;
    const email = `priv-${n}@example.org`.toLowerCase();
    const fideId = `77${Math.floor(100000 + Math.random() * 899999)}`;
    const nationalId = `NID${n}`;
    const pkz = `PKZ${n}`;
    const staffRemark = `staff-note-${n}`;
    secrets.emails.push(email);
    secrets.identities.push(fideId, nationalId, pkz);
    secrets.staffRemarks.push(staffRemark);
    const res = await driver.rawRequest("POST", `/api/tournaments/${t.id}/players`, {
      name: `${tag}-Spieler ${i}`,
      email,
      birthDate: "1987-03-14",
      fideId,
      nationalId,
      pkz,
      dwzIndex: 42,
      staffRemark,
      ratingNational: 2100 - i * 50,
      ratingInternational: 0,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    players.push(res.body as Division["players"][number]);
  }
  const teams: Division["teams"] = [];
  for (const [i, p] of players.entries()) {
    const team = await driver.createTeam(t.id, { name: `${name} Team ${i + 1}` });
    await driver.assignMembers(t.id, team.id, [{ playerId: p.id, boardNumber: 1 }]);
    teams.push({ id: team.id, name: team.name });
  }
  const full = await driver.getTournament(t.id);
  return { id: t.id, slug: String((full as unknown as { publicSlug: string }).publicSlug ?? t.id), name, teams, players };
}

/** The result of a board when `homeWins` (one board, whiteIsHome known or the home team White on odd boards). */
function boardResult(bp: { boardNumber: number; whiteIsHome?: boolean | null }, homeWins: boolean): string {
  const homeWhite = bp.whiteIsHome ?? bp.boardNumber % 2 === 1;
  return homeWhite === homeWins ? "WHITE_WIN" : "BLACK_WIN";
}

/** Round `n`'s results by the director: the team created first wins. */
async function playRound(driver: TournamentDriver, d: Division, n: number) {
  const order = (teamId: string) => d.teams.findIndex((t) => t.id === teamId);
  const round = await driver.getRound(d.id, n);
  const results = (round.teamPairings ?? []).flatMap((tp) =>
    tp.boardPairings.map((bp) => ({
      boardPairingId: bp.id,
      result: boardResult(bp as { boardNumber: number; whiteIsHome?: boolean | null }, order(tp.homeTeam.id) < order(tp.awayTeam!.id)),
    })),
  );
  expect(results.length).toBeGreaterThan(0);
  await driver.submitBoardResults(d.id, n, results);
}

interface DivisionJson {
  division: { id: string; name: string; type: string; rounds: number; boardCount: number };
  table: {
    afterRound: number | null;
    roundsCounted: number;
    totalRounds: number;
    tiebreakColumns: { type: string; abbreviation: string }[];
    rows: {
      rank: number;
      teamId: string;
      name: string;
      matchPoints: number;
      gamePoints: number;
      tiebreaks: number[];
      zone: { zone: string | null; undecided: boolean } | null;
      deducted: boolean;
      withdrawn: boolean;
      cells: unknown[] | null;
    }[];
    notes: unknown[];
    zonesShown: boolean;
    crosstable: boolean;
  } | null;
  tableElsewhere: string | null;
  progress: unknown;
  matchDays: { roundNumber: number; date: string | null; fixtures: { teamPairingId: string }[] }[];
}

interface MatchJson {
  division: { id: string };
  match: {
    id: string;
    roundNumber: number;
    home: { id: string; name: string };
    away: { id: string; name: string } | null;
    homeScore: number | null;
    awayScore: number | null;
    decided: boolean;
    report: string | null;
    official: boolean;
    lineupsPublic: boolean;
    boards: {
      board: number;
      home: { name: string; rating: number } | null;
      away: { name: string; rating: number } | null;
      homeColor: string;
      result: string | null;
      officialResult: string | null;
      homePoints: number | null;
      awayPoints: number | null;
      forfeit: boolean;
    }[];
    facts: { at: string | null; clubRemark: string | null; directorRemark: string | null; venue: { name: string } | null };
  };
}

interface HubNode {
  division: {
    id: string;
    name: string;
    key: string;
    leaders: { teamId: string; name: string }[];
    roundsCounted: number;
    totalRounds: number;
    nextMatchDay: string | null;
    promotionTo: { id: string } | null;
    relegationTo: { id: string }[];
  };
  children: HubNode[];
}

test.describe("team leagues: public league pages and JSON", () => {
  test("division, statistics, match card, team, Ligenplan, club: shapes, privacy, 404s, pages", async ({ driver, playwright }) => {
    test.setTimeout(300_000);
    const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
    const anon: APIRequestContext = await playwright.request.newContext({ baseURL: BASE_URL });
    try {
      const secrets: Secrets = { uid: uniqueId(), emails: [], identities: [], staffRemarks: [] };
      const season = await createEvent(driver, { fields: { kind: "LEAGUE_SEASON", seasonLabel: "2026/27" } });
      const seasonKey = season.publicSlug || season.id;

      // The divisions: Oberliga (one relegated) above Landesliga (one promoted), a DRAFT Kreisliga.
      const ol = await division(driver, "Oberliga", { eventId: season.id, leagueLevel: 1, promotionSlots: 0, relegationSlots: 1 }, secrets);
      const ll = await division(driver, "Landesliga", { eventId: season.id, leagueLevel: 2, promotionSlots: 1, relegationSlots: 0 }, secrets);
      expect((await driver.rawRequest("PUT", `/api/tournaments/${ll.id}`, { parentDivisionId: ol.id })).status).toBe(200);
      const draft = await division(driver, "Kreisliga", { eventId: season.id, leagueLevel: 3, visibility: "DRAFT" }, secrets);
      // A team round robin outside any league, published.
      const outside = await division(driver, "Stadtmeisterschaft", {}, secrets);

      // A club with contact data and a venue (Landesliga team 1), one only in the DRAFT division.
      const contact = { contactName: `Kontakt ${secrets.uid}`, contactEmail: `contact-${secrets.uid}@example.org`.toLowerCase(), contactPhone: `+49 711 ${secrets.uid.replace(/\D/g, "").slice(0, 6) || "123456"}9` };
      const club = await driver.rawRequest("POST", "/api/league/clubs", {
        name: `SK Öffentlich ${secrets.uid}`,
        website: "https://example.org/sk",
        ...contact,
      });
      expect(club.status, JSON.stringify(club.body)).toBe(201);
      const clubId = (club.body as { id: string }).id;
      const venue = await driver.rawRequest("POST", `/api/league/clubs/${clubId}/venues`, { name: "Gemeindesaal", city: "Esslingen" });
      expect(venue.status, JSON.stringify(venue.body)).toBe(201);
      expect((await driver.rawRequest("PUT", `/api/tournaments/${ll.id}/teams/${ll.teams[0].id}/club`, { leagueClubId: clubId, clubTeamNumber: 1 })).status).toBe(200);
      const draftClub = await driver.rawRequest("POST", "/api/league/clubs", { name: `SV Entwurf ${secrets.uid}` });
      expect(draftClub.status).toBe(201);
      const draftClubId = (draftClub.body as { id: string }).id;
      expect((await driver.rawRequest("PUT", `/api/tournaments/${draft.id}/teams/${draft.teams[0].id}/club`, { leagueClubId: draftClubId, clubTeamNumber: 1 })).status).toBe(200);

      // The schedules; the Landesliga's match days; the Oberliga played out, the Landesliga's round 1.
      for (const d of [ol, ll, draft]) await driver.generateRound(d.id);
      const calendar = await driver.rawRequest("PUT", `/api/league/seasons/${season.id}/calendar`, {
        divisions: [{ tournamentId: ll.id, matchDays: DAYS.map((dateTime, i) => ({ roundNumber: i + 1, dateTime })) }],
      });
      expect(calendar.status, JSON.stringify(calendar.body)).toBe(200);
      for (const n of [1, 2, 3]) await playRound(driver, ol, n);
      await playRound(driver, ll, 1);
      await playRound(driver, draft, 1);

      // A Landesliga round-1 match with a club remark (public) and a director's note (internal).
      const llRound1 = await driver.getRound(ll.id, 1);
      const match = llRound1.teamPairings!.find((tp) => tp.awayTeam)!;
      const directorNote = `director-note-${secrets.uid}`;
      const clubNote = `club-note-${secrets.uid}`;
      const facts = await driver.rawRequest("PATCH", `/api/tournaments/${ll.id}/team-matches/${match.id}`, { clubRemark: clubNote, directorRemark: directorNote });
      expect(facts.status, JSON.stringify(facts.body)).toBe(200);
      const olMatch = (await driver.getRound(ol.id, 1)).teamPairings!.find((tp) => tp.awayTeam)!;

      // Every public answer is kept for the privacy check at the end.
      const bodies: { url: string; text: string; json?: unknown }[] = [];
      const get = async (url: string) => {
        const res = await anon.get(url, { headers: { Accept: "application/json" } });
        const text = await res.text();
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          json = undefined;
        }
        if (res.status() === 200) bodies.push({ url, text, json });
        return { status: res.status(), headers: res.headers(), json, text };
      };
      const getJson = async <T>(url: string): Promise<T> => {
        const res = await get(url);
        expect(res.status, `${url}: ${res.text.slice(0, 300)}`).toBe(200);
        expect(res.headers["cache-control"], url).toBe(CACHE);
        return res.json as T;
      };

      // ── division.json ──
      const olView = await getJson<DivisionJson>(`/api/public/tournaments/${ol.slug}/division.json`);
      expect(olView.division).toMatchObject({ id: ol.id, name: "Oberliga", type: "RR_TEAM", rounds: 3, boardCount: 1 });
      expect(olView.tableElsewhere).toBeNull();
      expect(olView.table).toMatchObject({ afterRound: 3, roundsCounted: 3, totalRounds: 3, zonesShown: true, crosstable: true });
      expect(olView.table!.rows.map((r) => r.teamId)).toEqual(ol.teams.map((t) => t.id));
      expect(olView.table!.rows.map((r) => r.matchPoints)).toEqual([6, 4, 2, 0]);
      expect(olView.table!.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
      expect(olView.table!.rows[3].zone).toMatchObject({ zone: "RELEGATION", undecided: false });
      expect(olView.table!.rows[0].zone?.zone ?? null).toBeNull();
      for (const r of olView.table!.rows) {
        expect(r.tiebreaks).toHaveLength(olView.table!.tiebreakColumns.length);
        expect(r.cells).toHaveLength(4);
        expect(r).toMatchObject({ deducted: false, withdrawn: false });
      }
      expect(olView.matchDays.map((d) => d.roundNumber)).toEqual([1, 2, 3]);
      expect(olView.matchDays.every((d) => d.fixtures.length === 2)).toBe(true);
      expect(olView.progress).toBeTruthy();
      // By id as well as by slug.
      expect((await getJson<DivisionJson>(`/api/public/tournaments/${ll.id}/division.json`)).division.id).toBe(ll.id);
      const llView = await getJson<DivisionJson>(`/api/public/tournaments/${ll.slug}/division.json`);
      expect(llView.table).toMatchObject({ afterRound: 1, roundsCounted: 1, totalRounds: 3 });
      expect(llView.table!.rows.reduce((s, r) => s + r.matchPoints, 0)).toBe(4);
      expect(llView.matchDays.map((d) => d.date)).toEqual(DAYS);

      // ── statistics.json ──
      const olStats = await getJson<{
        division: { id: string };
        minGames: number;
        topScorers: { name: string; points: number; games: number; teams: { id: string }[] }[];
        bestPercentage: unknown[];
        perBoard: { board: number; entries: { name: string; points: number }[] }[];
      }>(`/api/public/tournaments/${ol.slug}/statistics.json`);
      expect(olStats.division.id).toBe(ol.id);
      expect(olStats.topScorers[0]).toMatchObject({ name: "Oberliga-Spieler 1", points: 3, games: 3 });
      expect(olStats.topScorers[0].teams.map((t) => t.id)).toEqual([ol.teams[0].id]);
      expect(Array.isArray(olStats.bestPercentage)).toBe(true);
      expect(olStats.perBoard.map((b) => b.board)).toEqual([1]);
      expect(olStats.perBoard[0].entries[0]).toMatchObject({ name: "Oberliga-Spieler 1", points: 3 });

      // ── matches/{matchId} ──
      const card = await getJson<MatchJson>(`/api/public/tournaments/${ll.slug}/matches/${match.id}`);
      expect(card.division.id).toBe(ll.id);
      expect(card.match).toMatchObject({ id: match.id, roundNumber: 1, decided: true, report: null, official: false, lineupsPublic: true });
      expect(card.match.home.id).toBe(match.homeTeam.id);
      expect(card.match.away?.id).toBe(match.awayTeam!.id);
      expect((card.match.homeScore ?? 0) + (card.match.awayScore ?? 0)).toBe(1);
      expect(card.match.boards).toHaveLength(1);
      expect(card.match.boards[0].home?.name).toMatch(/^Landesliga-Spieler \d$/);
      expect(card.match.boards[0].result).toMatch(/^(WHITE|BLACK)_WIN$/);
      expect((card.match.boards[0].homePoints ?? 0) + (card.match.boards[0].awayPoints ?? 0)).toBe(1);
      expect(card.match.facts).toMatchObject({ at: DAYS[0], clubRemark: clubNote, directorRemark: null });

      // ── teams/{teamId} ──
      const teamPage = await getJson<{
        division: { id: string };
        team: { id: string; name: string; clubId: string | null; clubName: string | null; withdrawn: boolean };
        place: { rank: number; teams: number; afterRound: number | null } | null;
        fixtures: { teamPairingId: string }[];
        squad: { name: string; rosterBoard: number | null; stats: { games: number; points: number } | null }[];
      }>(`/api/public/tournaments/${ll.slug}/teams/${ll.teams[0].id}`);
      expect(teamPage.team).toMatchObject({ id: ll.teams[0].id, clubId, withdrawn: false });
      expect(teamPage.place).toMatchObject({ rank: 1, teams: 4, afterRound: 1 });
      expect(teamPage.fixtures).toHaveLength(3);
      expect(teamPage.squad).toEqual([expect.objectContaining({ name: "Landesliga-Spieler 1", rosterBoard: 1, stats: expect.objectContaining({ games: 1, points: 1 }) })]);

      // ── Phase 3 feeds of the same division ──
      const fixturesJson = await get(`/api/public/tournaments/${ll.slug}/fixtures.json`);
      expect(fixturesJson.status).toBe(200);
      const ical = await get(`/api/public/tournaments/${ll.slug}/teams/${ll.teams[0].id}/ical`);
      expect(ical.status).toBe(200);
      expect(ical.headers["content-type"]).toContain("text/calendar");
      expect(ical.text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
      for (const f of teamPage.fixtures) expect(ical.text).toContain(`UID:match-${f.teamPairingId}@openpairing2`);

      // ── league.json (the Ligenplan) ──
      const hub = await getJson<{ season: { id: string; seasonLabel: string | null }; divisions: HubNode[] }>(`/api/public/events/${seasonKey}/league.json`);
      expect(hub.season).toMatchObject({ id: season.id, seasonLabel: "2026/27" });
      expect(hub.divisions).toHaveLength(1);
      const olNode = hub.divisions[0];
      expect(olNode.division).toMatchObject({ id: ol.id, name: "Oberliga", key: ol.slug, roundsCounted: 3, totalRounds: 3, promotionTo: null });
      expect(olNode.division.leaders).toEqual([{ teamId: ol.teams[0].id, name: ol.teams[0].name }]);
      expect(olNode.division.relegationTo.map((x) => x.id)).toEqual([ll.id]);
      expect(olNode.children).toHaveLength(1);
      const llNode = olNode.children[0];
      expect(llNode.division).toMatchObject({ id: ll.id, roundsCounted: 1, totalRounds: 3, promotionTo: { id: ol.id } });
      expect(llNode.division.nextMatchDay).toBe(DAYS[1]);
      expect(llNode.division.leaders.length).toBeGreaterThan(0);
      // The DRAFT division: nowhere in the Ligenplan.
      const hubText = JSON.stringify(hub);
      expect(hubText).not.toContain(draft.id);
      expect(hubText).not.toContain("Kreisliga");

      // ── season statistics.json ──
      const seasonStats = await getJson<{ season: { id: string }; topScorers: { name: string; teams: { tournamentId: string }[] }[] }>(
        `/api/public/events/${seasonKey}/statistics.json`,
      );
      expect(seasonStats.season.id).toBe(season.id);
      expect(seasonStats.topScorers[0].name).toBe("Oberliga-Spieler 1");
      // Only published divisions count.
      expect(seasonStats.topScorers.flatMap((l) => l.teams.map((t) => t.tournamentId))).not.toContain(draft.id);

      // ── club.json ──
      const clubJson = await getJson<{
        season: { id: string };
        club: { id: string; name: string; website: string | null; venues: { name: string }[]; teams: { id: string; tournament: { id: string } }[] };
        statistics: { topScorers: unknown[] };
      }>(`/api/public/events/${seasonKey}/clubs/${clubId}/club.json`);
      expect(clubJson.club).toMatchObject({ id: clubId, website: "https://example.org/sk" });
      expect(clubJson.club.venues.map((v) => v.name)).toEqual(["Gemeindesaal"]);
      expect(clubJson.club.teams.map((t) => t.id)).toEqual([ll.teams[0].id]);
      expect(clubJson.statistics.topScorers.length).toBeGreaterThan(0);

      // ── 404s ──
      const notFound: string[] = [
        // Not a league division (a published team round robin outside any season).
        `/api/public/tournaments/${outside.slug}/division.json`,
        `/api/public/tournaments/${outside.slug}/statistics.json`,
        `/api/public/tournaments/${outside.slug}/teams/${outside.teams[0].id}`,
        `/api/public/tournaments/${outside.slug}/matches/${match.id}`,
        // The DRAFT division, by slug and by id.
        `/api/public/tournaments/${draft.slug}/division.json`,
        `/api/public/tournaments/${draft.id}/statistics.json`,
        `/api/public/tournaments/${draft.id}/teams/${draft.teams[0].id}`,
        // Unknown and foreign ids.
        `/api/public/tournaments/no-such-division-${secrets.uid}/division.json`,
        `/api/public/tournaments/${ll.slug}/matches/no-such-match`,
        `/api/public/tournaments/${ll.slug}/matches/${olMatch.id}`,
        `/api/public/tournaments/${ll.slug}/teams/no-such-team`,
        `/api/public/tournaments/${ll.slug}/teams/${ol.teams[0].id}`,
        `/api/public/events/no-such-season-${secrets.uid}/league.json`,
        `/api/public/events/no-such-season-${secrets.uid}/statistics.json`,
        `/api/public/events/${seasonKey}/clubs/no-such-club/club.json`,
        // A club whose only team plays in the DRAFT division.
        `/api/public/events/${seasonKey}/clubs/${draftClubId}/club.json`,
      ];
      // An event that is not a league season.
      const plainEvent = await createEvent(driver);
      const plainT = await driver.createTournament({ ...new TournamentBuilder().rrTeam(1).withRounds(3).published().build(), eventId: plainEvent.id });
      expect(plainT.id).toBeTruthy();
      notFound.push(`/api/public/events/${plainEvent.publicSlug || plainEvent.id}/league.json`, `/api/public/events/${plainEvent.id}/statistics.json`);
      for (const url of notFound) {
        const res = await get(url);
        expect(res.status, `${url}: ${res.text.slice(0, 200)}`).toBe(404);
      }

      // ── HTML pages ──
      const pages: [string, string][] = [
        [`/public/tournaments/${ll.slug}/division`, "division-table"],
        [`/public/tournaments/${ol.slug}/division`, "division-table"],
        [`/public/tournaments/${ll.slug}/statistics`, "league-stats"],
        [`/public/tournaments/${ll.slug}/teams/${ll.teams[0].id}`, "team-squad"],
        [`/public/tournaments/${ll.slug}/matches/${match.id}`, "match-card"],
        [`/public/events/${seasonKey}`, "season-ligenplan"],
        [`/public/events/${seasonKey}/statistics`, "league-stats"],
        [`/public/events/${seasonKey}/clubs/${clubId}`, "club-teams"],
      ];
      for (const [url, testId] of pages) {
        const res = await anon.get(url, { headers: { Accept: "text/html" } });
        const html = await res.text();
        expect(res.status(), `${url}: ${html.slice(0, 200)}`).toBe(200);
        expect(html, url).toContain(`data-testid="${testId}"`);
        bodies.push({ url, text: html });
      }
      // The Ligenplan page names no DRAFT division either.
      const hubHtml = bodies.find((b) => b.url === `/public/events/${seasonKey}`)!.text;
      expect(hubHtml).not.toContain(draft.id);
      // Not a league division / a DRAFT one: no page. (Next streams the page
      // under the segment's loading boundary, so notFound() can arrive as the
      // 404 fallback inside a 200 — the pattern of the other page specs.)
      for (const url of [
        `/public/tournaments/${outside.slug}/division`,
        `/public/tournaments/${outside.slug}/statistics`,
        `/public/tournaments/${draft.slug}/division`,
        `/public/tournaments/${ll.slug}/matches/${olMatch.id}`,
        `/public/tournaments/${ll.slug}/teams/${ol.teams[0].id}`,
      ]) {
        const res = await anon.get(url, { headers: { Accept: "text/html" } });
        const html = await res.text();
        expect(res.status() === 404 || html.includes("NEXT_HTTP_ERROR_FALLBACK;404"), url).toBe(true);
        expect(html).not.toContain('data-testid="division-table"');
      }

      // ── Privacy: nothing private in any public answer ──
      const claimCodes = [...ol.players, ...ll.players].map((p) => p.claimCode).filter((c): c is string => typeof c === "string" && c.length > 0);
      const markers = [
        ...secrets.emails,
        ...secrets.identities,
        ...secrets.staffRemarks,
        ...claimCodes,
        contact.contactName,
        contact.contactEmail,
        contact.contactPhone,
        directorNote,
        "1987-03-14",
      ];
      expect(bodies.length).toBeGreaterThan(15);
      for (const b of bodies) {
        for (const m of markers) expect(b.text.includes(m), `${b.url} contains ${m}`).toBe(false);
        if (b.json !== undefined) expect(privacyLeaks(b.json), b.url).toEqual([]);
      }
    } finally {
      await anon.dispose();
    }
  });
});
