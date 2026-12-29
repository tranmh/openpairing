import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../../../fixtures/base";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { TournamentBuilder } from "../../../data/tournament-builder";
import { generatePlayers } from "../../../data/player-builder";
import { alternatingResults } from "../../../data/result-generators";

/**
 * GET /api/tournaments/:id/export/swt end to end (docs/plans/swt-team-and-export.md,
 * Phase 6 "Round trip", DB level): a tournament → its SwissChess `.SWT` →
 * POST /api/tournaments/swt-import → a second tournament with the same type,
 * status, planned rounds, players (names, clubs, ratings, ids, active flags),
 * per-round results and standings (teams: match points and board points).
 *
 * Sources: the scrubbed real SwissChess files (a Swiss, a WAM group, a team
 * Swiss), the crafted in-progress files (individual and team), and
 * tournaments made in the app (a round robin in progress, a WAM with two
 * groups → zip). No pairing engine needed (bbpPairings may be missing here):
 * round robins and WAM groups are drawn by Berger tables.
 */

const SWT_FIXTURES = path.join(__dirname, "..", "..", "..", "..", "src", "lib", "parsers", "swt", "__tests__", "fixtures");
const REAL = path.join(SWT_FIXTURES, "real", "swisschess");
const CRAFTED = path.join(SWT_FIXTURES, "crafted");

/** The driver's auth cookies as one header (multipart uploads cannot reuse driver.headers()). */
async function getCookieHeader(driver: unknown): Promise<string> {
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") return await maybeUi.cookieHeader();
  const maybeApi = driver as { headers: () => Record<string, string> };
  return maybeApi.headers().cookie ?? "";
}

/** POST /api/tournaments/swt-import; returns the new tournament's id (asserts the 201). */
async function importSwt(
  driver: TournamentDriver,
  request: APIRequestContext,
  name: string,
  buffer: Buffer,
): Promise<string> {
  const cookie = await getCookieHeader(driver);
  const res = await request.post("/api/tournaments/swt-import", {
    multipart: {
      file: { name, mimeType: "application/octet-stream", buffer },
      ratedFide: "false",
      ratedNational: "false",
    },
    headers: cookie ? { cookie } : {},
  });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

interface Snapshot {
  tournament: { type: string; status: string; rounds: number };
  players: unknown[];
  teams: unknown[];
  rounds: unknown[];
  standings: unknown[];
}

/** Every round that exists (1 … planned), by GET. */
async function roundsOf(driver: TournamentDriver, id: string, planned: number): Promise<RoundData[]> {
  const out: RoundData[] = [];
  for (let n = 1; n <= planned; n++) {
    const res = await driver.rawRequest("GET", `/api/tournaments/${id}/rounds/${n}`);
    if (res.status === 404) break;
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    out.push(res.body as RoundData);
  }
  return out;
}

const nameOf = (p: { name: string } | null | undefined) => p?.name ?? "-";

/**
 * What must survive the round trip, keyed by names (ids differ between the
 * two tournaments). Standings: ranked rows (`ranked`) or a name → score map
 * (an app tournament and its import may order ties by different tiebreaks).
 */
async function snapshot(driver: TournamentDriver, id: string, opts: { ranked?: boolean } = {}): Promise<Snapshot> {
  const t = await driver.getTournament(id);
  const team = /TEAM/.test(String(t.type));
  const players = (await driver.getPlayers(id))
    .slice()
    .sort((a, b) => a.startingRank - b.startingRank)
    .map((p) => ({
      name: p.name,
      club: p.club ?? null,
      ratingNational: p.ratingNational,
      ratingInternational: p.ratingInternational,
      fideId: p.fideId ?? null,
      nationalId: p.nationalId ?? null,
      pkz: p.pkz ?? null,
      active: p.active ?? true,
    }));
  const names = new Map((await driver.getPlayers(id)).map((p) => [p.id, p.name]));
  const teams = team
    ? (await driver.getTeams(id))
        .slice()
        .sort((a, b) => a.startingRank - b.startingRank)
        .map((tm) => ({
          name: tm.name,
          members: tm.members
            .slice()
            .sort((a, b) => a.boardNumber - b.boardNumber)
            .map((m) => names.get(m.playerId)),
        }))
    : [];
  const rounds = (await roundsOf(driver, id, Number(t.rounds))).map((r) => ({
    round: r.roundNumber,
    status: r.status,
    games: team
      ? (r.teamPairings ?? []).map((m) => ({
          match: `${m.homeTeam.name} - ${m.awayTeam?.name ?? "bye"}`,
          boards: m.boardPairings
            .slice()
            .sort((a, b) => a.boardNumber - b.boardNumber)
            .map((b) => `${b.boardNumber}: ${nameOf(b.whitePlayer)} - ${nameOf(b.blackPlayer)} ${b.result}`),
        }))
      : // Byes after the games: a SwissChess file seats the bye after the
        // last game, the app's round robin on board 1 (a display order only).
        (r.pairings ?? [])
          .slice()
          .sort((a, b) => Number(a.blackPlayerId === null) - Number(b.blackPlayerId === null) || a.boardNumber - b.boardNumber)
          .map((p) => `${nameOf(p.whitePlayer)} - ${nameOf(p.blackPlayer)} ${p.result}`),
  }));
  let standings: unknown[];
  if (team) {
    const res = await driver.rawRequest("GET", `/api/tournaments/${id}/standings`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = (res.body as { rows: { rank: number; name: string; matchPoints: number; gamePoints: number }[] }).rows;
    standings = rows.map((r) => ({ name: r.name, matchPoints: r.matchPoints, boardPoints: r.gamePoints }));
    if (!opts.ranked) standings = [...standings].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  } else {
    const rows = await driver.getStandings(id);
    standings = opts.ranked
      ? rows.map((r) => ({ rank: r.rank, name: r.name, score: r.score }))
      : rows.map((r) => ({ name: r.name, score: r.score })).sort((a, b) => a.name.localeCompare(b.name));
  }
  return {
    tournament: { type: String(t.type), status: String(t.status), rounds: Number(t.rounds) },
    players,
    teams,
    rounds,
    standings,
  };
}

/** Export one tournament as `.SWT`, import the bytes again, compare; returns the second id. */
async function roundTrip(
  driver: TournamentDriver,
  request: APIRequestContext,
  id: string,
  opts: { ranked?: boolean } = {},
): Promise<{ id: string; first: Snapshot; second: Snapshot }> {
  const exported = await driver.exportSwt(id);
  expect(exported.contentType).toBe("application/octet-stream");
  expect(exported.filename).toMatch(/\.swt$/);
  const copy = await importSwt(driver, request, exported.filename ?? "export.swt", exported.bytes);
  const first = await snapshot(driver, id, opts);
  const second = await snapshot(driver, copy, opts);
  expect(second).toEqual(first);
  return { id: copy, first, second };
}

test.describe("SwissChess .SWT export API — round trip through the importer", () => {
  const cases: { file: string; dir: string; type: string; status?: string }[] = [
    { file: "wjpt-u10.swt", dir: REAL, type: "SWISS", status: "COMPLETED" },
    { file: "wam-group-01.swt", dir: REAL, type: "ROUND_ROBIN", status: "COMPLETED" },
    { file: "wvmm-u10.swt", dir: REAL, type: "SWISS_TEAM", status: "COMPLETED" },
    { file: "swiss-in-progress.swt", dir: CRAFTED, type: "SWISS", status: "IN_PROGRESS" },
    { file: "swiss-in-progress-open-bye.swt", dir: CRAFTED, type: "SWISS", status: "IN_PROGRESS" },
    { file: "swiss-team-in-progress.swt", dir: CRAFTED, type: "SWISS_TEAM", status: "IN_PROGRESS" },
  ];
  for (const { file, dir, type, status } of cases) {
    test(`${file}: import → export → import gives the same tournament`, async ({ driver, request }) => {
      const id = await importSwt(driver, request, file, readFileSync(path.join(dir, file)));
      let copy: string | null = null;
      try {
        const result = await roundTrip(driver, request, id, { ranked: true });
        copy = result.id;
        expect(result.first.tournament).toMatchObject({ type, status });
        expect(result.first.players.length).toBeGreaterThan(0);
        expect(result.first.rounds.length).toBeGreaterThan(0);
      } finally {
        await driver.deleteTournament(id);
        if (copy) await driver.deleteTournament(copy);
      }
    });
  }

  // Six players; five players add a bye in every round (the "spielfrei" entry of the file).
  for (const count of [6, 5]) {
    test(`a round robin made in the app (${count} players), one round played and the others open → same tournament`, async ({
      driver,
      request,
    }) => {
      const t = await driver.createTournament(
        new TournamentBuilder().roundRobin().withRounds(5).withName(`SWT RR Export ${count}`).build(),
      );
      let copy: string | null = null;
      try {
        await driver.addPlayersBulk(t.id, generatePlayers(count, { clubCount: 3 }));
        // A round robin's POST creates every round; play round 1 only.
        await driver.generateRound(t.id);
        const round1 = await driver.getRound(t.id, 1);
        await driver.submitResults(t.id, 1, alternatingResults(round1.pairings ?? []));
        const result = await roundTrip(driver, request, t.id);
        copy = result.id;
        expect(result.first.tournament).toMatchObject({ type: "ROUND_ROBIN", status: "IN_PROGRESS", rounds: 5 });
        expect(result.first.rounds).toHaveLength(5);
        expect((result.first.rounds[0] as { status: string }).status).toBe("COMPLETED");
        expect((result.first.rounds[1] as { status: string }).status).not.toBe("COMPLETED");
      } finally {
        await driver.deleteTournament(t.id);
        if (copy) await driver.deleteTournament(copy);
      }
    });
  }

  test("a WAM made in the app: a zip with one .swt per group, each re-imports with its group's games and scores", async ({
    driver,
    request,
  }) => {
    const t = await driver.createTournament(new TournamentBuilder().wam().withRounds(3).withName("SWT WAM Export").build());
    const copies: string[] = [];
    try {
      const groups = ["A", "A", "A", "A", "B", "B", "B", "B"];
      await driver.addPlayersBulk(t.id, generatePlayers(8, { groupSplit: groups, clubCount: 2 }));
      const gen = await driver.rawRequest("POST", `/api/tournaments/${t.id}/rounds`);
      expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(300);
      // Each player's score in the WAM, summed from its games (the WAM
      // standings are grouped; the group files must give the same scores).
      const wamScores = new Map<string, number>();
      const add = (name: string, points: number) => wamScores.set(name, (wamScores.get(name) ?? 0) + points);
      const POINTS: Record<string, [number, number]> = { WHITE_WIN: [1, 0], BLACK_WIN: [0, 1], DRAW: [0.5, 0.5] };
      for (let n = 1; n <= 3; n++) {
        const round = await driver.getRound(t.id, n);
        await driver.submitResults(t.id, n, alternatingResults(round.pairings ?? []));
        for (const p of (await driver.getRound(t.id, n)).pairings ?? []) {
          const [w, b] = POINTS[p.result] ?? [0, 0];
          add(nameOf(p.whitePlayer), w);
          if (p.blackPlayer) add(p.blackPlayer.name, b);
        }
      }
      const players = await driver.getPlayers(t.id);
      const groupOf = new Map(players.map((p) => [p.name, p.group]));

      const exported = await driver.exportSwt(t.id);
      expect(exported.contentType).toBe("application/zip");
      expect(exported.filename).toMatch(/-swt\.zip$/);
      const zip = await JSZip.loadAsync(exported.bytes);
      const files = Object.keys(zip.files).sort();
      expect(files).toHaveLength(2);
      expect(files.every((f) => f.endsWith(".swt"))).toBe(true);

      for (const [i, file] of files.entries()) {
        const group = ["A", "B"][i];
        const bytes = Buffer.from(await zip.file(file)!.async("uint8array"));
        const id = await importSwt(driver, request, file, bytes);
        copies.push(id);
        const imported = await snapshot(driver, id);
        expect(imported.tournament).toMatchObject({ type: "ROUND_ROBIN", status: "COMPLETED", rounds: 3 });
        const names = (imported.players as { name: string }[]).map((p) => p.name);
        expect(names).toHaveLength(4);
        expect(names.every((n) => groupOf.get(n) === group)).toBe(true);
        for (const row of imported.standings as { name: string; score: number }[]) {
          expect(row.score, row.name).toBe(wamScores.get(row.name));
        }

        // `group=<name>` answers that group's single file, byte for byte the zip's.
        const single = await driver.exportSwt(t.id, { group });
        expect(single.contentType).toBe("application/octet-stream");
        expect(single.filename).toMatch(new RegExp(`-${group.toLowerCase()}\\.swt$`));
        expect(Buffer.compare(single.bytes, bytes)).toBe(0);
      }

      const unknown = await driver.rawRequest("GET", `/api/tournaments/${t.id}/export/swt?group=Z`);
      expect(unknown.status).toBe(400);
    } finally {
      await driver.deleteTournament(t.id);
      for (const id of copies) await driver.deleteTournament(id);
    }
  });

  test("a knockout tournament is a plain-text 400", async ({ driver }) => {
    const t = await driver.createTournament(new TournamentBuilder().knockout().withName("SWT KO Export").build());
    try {
      await driver.addPlayersBulk(t.id, generatePlayers(4));
      const res = await driver.rawRequest("GET", `/api/tournaments/${t.id}/export/swt`);
      expect(res.status).toBe(400);
      expect(typeof res.body).toBe("string");
      expect(String(res.body).length).toBeGreaterThan(0);
    } finally {
      await driver.deleteTournament(t.id);
    }
  });

  test("`check=1` answers the exporter's notes as JSON, without the bytes", async ({ driver, request }) => {
    const id = await importSwt(driver, request, "wvmm-u10.swt", readFileSync(path.join(REAL, "wvmm-u10.swt")));
    try {
      const res = await driver.rawRequest("GET", `/api/tournaments/${id}/export/swt?check=1`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const body = res.body as { files: { fileName: string; group?: string; notes: { code: string; message: string }[] }[] };
      expect(body.files).toHaveLength(1);
      expect(body.files[0].fileName).toMatch(/\.swt$/);
      expect(body.files[0].notes.map((n) => n.code)).toContain("UNPROVEN_FIELDS");
      for (const n of body.files[0].notes) expect(n.message).toBeTruthy();
    } finally {
      await driver.deleteTournament(id);
    }
  });
});
