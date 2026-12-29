import { test, expect } from "../../../fixtures/base";
import type { APIRequestContext } from "@playwright/test";
import type { RoundData, TournamentDriver } from "../../../drivers/tournament-driver";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * POST /api/tournaments/swt-import end to end: a pseudonymized SwissChess
 * `.SWT` fixture (src/lib/parsers/swt/__tests__/fixtures/real/swisschess/)
 * becomes an owned tournament whose players, status and standings match the
 * fixture's expectations.json; a file the parser cannot read is an explained
 * 400. A team file becomes a team tournament with its teams, rosters, matches
 * and team standings.
 */

const SWT_FIXTURES = path.join(__dirname, "..", "..", "..", "..", "src", "lib", "parsers", "swt", "__tests__", "fixtures");
const FIXTURES = path.join(SWT_FIXTURES, "real", "swisschess");
/** Crafted files kept byte-identical to their specs by src/lib/parsers/swt/__tests__/crafted-fixtures.test.ts. */
const CRAFTED = path.join(SWT_FIXTURES, "crafted");

interface SwtExpectation {
  players: number;
  rounds: number;
  type: string;
  status: string;
  scores: Record<string, number>;
}

const EXPECTATIONS: Record<string, SwtExpectation> = JSON.parse(
  readFileSync(path.join(FIXTURES, "expectations.json"), "utf-8"),
);

/** The team fixture's entry (see buildSwtTeamExpectation in scripts/decode-swt.ts). */
interface SwtTeamExpectation {
  kind: "team";
  players: number;
  teams: number;
  rounds: number;
  type: string;
  status: string;
  boardCount: number;
  colorForHome: string;
  warningCodes: string[];
  /** Team name → player labels in roster order. */
  rosters: Record<string, string[]>;
  /** Round → its matches. */
  matches: Record<string, { home: string; away: string | null; score: [number, number] }[]>;
  standings: Record<string, { matchPoints: number; boardPoints: number }>;
}

/** A team standings row of GET /api/tournaments/:id/standings. */
interface TeamStandingsRow {
  teamId: string;
  name: string;
  matchPoints: number;
  gamePoints: number;
}

/**
 * The driver's auth cookies as one header: multipart uploads cannot reuse
 * driver.headers() (its JSON Content-Type would clobber the boundary), and the
 * UI driver keeps its cookies on the browser context.
 */
async function getCookieHeader(driver: unknown): Promise<string> {
  const maybeUi = driver as { cookieHeader?: () => Promise<string> };
  if (typeof maybeUi.cookieHeader === "function") return await maybeUi.cookieHeader();
  const maybeApi = driver as { headers: () => Record<string, string> };
  return maybeApi.headers().cookie ?? "";
}

/** Uploads one `.SWT` file (crafted by default); returns the created tournament's id (asserts the 201). */
async function importSwt(
  driver: TournamentDriver,
  request: APIRequestContext,
  file: string,
  dir: string = CRAFTED,
): Promise<{ id: string; warnings: { code: string }[] }> {
  const cookie = await getCookieHeader(driver);
  const res = await request.post("/api/tournaments/swt-import", {
    multipart: {
      file: { name: file, mimeType: "application/octet-stream", buffer: readFileSync(path.join(dir, file)) },
    },
    headers: cookie ? { cookie } : {},
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: string; warnings: { code: string }[] };
}

/** Team standings by team name: match points and board points. */
async function teamStandings(
  driver: TournamentDriver,
  id: string,
): Promise<Record<string, { matchPoints: number; boardPoints: number }>> {
  const res = await driver.rawRequest("GET", `/api/tournaments/${id}/standings`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const rows = (res.body as { rows: TeamStandingsRow[] }).rows;
  return Object.fromEntries(rows.map((r) => [r.name, { matchPoints: r.matchPoints, boardPoints: r.gamePoints }]));
}

/** A team round's matches as "home-away" with board lines "white-black result" (player label before the comma). */
function teamBoards(round: RoundData): [string, string[]][] {
  const n = (p: { name: string } | null | undefined) => (p ? p.name.split(",")[0].replace(/^Crafted/, "") : "-");
  return (round.teamPairings ?? []).map((m) => [
    `${m.homeTeam.name}-${m.awayTeam?.name ?? "bye"}`,
    m.boardPairings
      .slice()
      .sort((a, b) => a.boardNumber - b.boardNumber)
      .map((b) => `${n(b.whitePlayer)}-${n(b.blackPlayer)} ${b.result}`),
  ]);
}

/** Scores by name ("Crafted<n>,Player" → "Crafted<n>"). */
async function scoresByName(driver: TournamentDriver, id: string): Promise<Record<string, number>> {
  const standings = await driver.getStandings(id);
  return Object.fromEntries(standings.map((s) => [s.name.split(",")[0], s.score]));
}

/** Pairing results of a round as "white-black result" by player name ("Crafted<n>" → n; bye: black "-"). */
function boards(round: RoundData): string[] {
  const n = (p: { name: string } | null | undefined) => (p ? p.name.replace(/^Crafted(\d+),.*$/, "$1") : "-");
  return (round.pairings ?? [])
    .slice()
    .sort((a, b) => a.boardNumber - b.boardNumber)
    .map((p) => `${n(p.whitePlayer)}-${n(p.blackPlayer)} ${p.result}`);
}

test.describe("SwissChess .SWT import API", () => {
  for (const file of ["wjpt-u10.swt", "wam-group-01.swt"]) {
    test(`${file} imports with its players, status and scores`, async ({ driver, request }) => {
      const expected = EXPECTATIONS[file];
      const cookie = await getCookieHeader(driver);
      const res = await request.post("/api/tournaments/swt-import", {
        multipart: {
          file: {
            name: file,
            mimeType: "application/octet-stream",
            buffer: readFileSync(path.join(FIXTURES, file)),
          },
          ratedFide: "false",
          ratedNational: "false",
        },
        headers: cookie ? { cookie } : {},
      });
      expect(res.status()).toBe(201);
      const created = (await res.json()) as { id: string; publicSlug: string; warnings: unknown[] };
      expect(created.id).toBeTruthy();
      expect(created.publicSlug).toBeTruthy();
      expect(Array.isArray(created.warnings)).toBe(true);

      const tournament = await driver.getTournament(created.id);
      expect(tournament.type).toBe(expected.type);
      expect(tournament.status).toBe(expected.status);
      expect(tournament.rounds).toBe(expected.rounds);

      const players = await driver.getPlayers(created.id);
      expect(players).toHaveLength(expected.players);
      expect(players.some((p) => /spielfrei/i.test(p.name))).toBe(false);

      // Fixture names are "<label>,<first name>"; expectations key by label.
      const standings = await driver.getStandings(created.id);
      expect(standings).toHaveLength(expected.players);
      const scores = Object.fromEntries(standings.map((s) => [s.name.split(",")[0], s.score]));
      expect(scores).toEqual(expected.scores);
    });
  }

  test("a file that is not a SwissChess tournament is an explained 400", async ({ driver, request }) => {
    const cookie = await getCookieHeader(driver);
    const res = await request.post("/api/tournaments/swt-import", {
      multipart: {
        file: {
          name: "renamed.swt",
          mimeType: "application/octet-stream",
          buffer: Buffer.from("012 Not a SwissChess file\n"),
        },
      },
      headers: cookie ? { cookie } : {},
    });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { error: string; details: { code: string; message: string } };
    expect(body.error).toBeTruthy();
    expect(body.details.code).toBe("TOO_SHORT");
    expect(body.details.message).toBeTruthy();
  });

  test("a truncated real file is refused with SIZE_MISMATCH", async ({ driver, request }) => {
    const cookie = await getCookieHeader(driver);
    const bytes = readFileSync(path.join(FIXTURES, "wjpt-u10.swt"));
    const res = await request.post("/api/tournaments/swt-import", {
      multipart: {
        file: { name: "cut.swt", mimeType: "application/octet-stream", buffer: bytes.subarray(0, bytes.length - 100) },
      },
      headers: cookie ? { cookie } : {},
    });
    expect(res.status()).toBe(400);
    expect(((await res.json()) as { details: { code: string } }).details.code).toBe("SIZE_MISMATCH");
  });

  // A tournament in progress: the open-round byte codes (result bytes 0) are
  // inferred, never seen in a real SwissChess file, so this path is checked live.
  test("a Swiss in progress imports IN_PROGRESS, its open round takes results and completes", async ({
    driver,
    request,
  }) => {
    const { id } = await importSwt(driver, request, "swiss-in-progress.swt");
    try {
      const tournament = await driver.getTournament(id);
      expect(tournament).toMatchObject({ type: "SWISS", status: "IN_PROGRESS", rounds: 3 });
      expect(await driver.getPlayers(id)).toHaveLength(6);

      const r1 = await driver.getRound(id, 1);
      expect(r1.status).toBe("COMPLETED");
      expect(boards(r1)).toEqual(["1-4 WHITE_WIN", "5-2 DRAW", "3-6 BLACK_WIN"]);

      const r2 = await driver.getRound(id, 2);
      expect(r2.status).not.toBe("COMPLETED");
      expect(boards(r2)).toEqual(["6-1 NOT_PLAYED", "2-3 NOT_PLAYED", "4-5 NOT_PLAYED"]);
      expect(await scoresByName(driver, id)).toEqual({
        Crafted1: 1, Crafted2: 0.5, Crafted3: 0, Crafted4: 0, Crafted5: 0.5, Crafted6: 1,
      });

      const results = ["WHITE_WIN", "DRAW", "BLACK_WIN"];
      const sorted = (r2.pairings ?? []).slice().sort((a, b) => a.boardNumber - b.boardNumber);
      await driver.submitResults(id, 2, sorted.map((p, i) => ({ pairingId: p.id, result: results[i] })));

      const after = await driver.getRound(id, 2);
      expect(after.status).toBe("COMPLETED");
      expect(boards(after)).toEqual(["6-1 WHITE_WIN", "2-3 DRAW", "4-5 BLACK_WIN"]);
      expect(await scoresByName(driver, id)).toEqual({
        Crafted1: 1, Crafted2: 1, Crafted3: 0.5, Crafted4: 0, Crafted5: 1.5, Crafted6: 2,
      });
      expect((await driver.getTournament(id)).status).toBe("IN_PROGRESS");

      // Round 3 needs the bbpPairings binary. Where it is installed the round
      // is generated; without it (some dev machines) the request still passes
      // every readiness check of the imported state and stops at the engine:
      // 409 ENGINE_FAILED "bbpPairings binary not found". Anything else fails.
      const gen = await driver.rawRequest("POST", `/api/tournaments/${id}/rounds`);
      if (gen.status === 409) {
        expect(gen.body, JSON.stringify(gen.body)).toMatchObject({
          code: "ENGINE_FAILED",
          error: expect.stringMatching(/binary not found/i),
        });
      } else {
        expect(gen.status, JSON.stringify(gen.body)).toBeLessThan(300);
        const r3 = await driver.getRound(id, 3);
        expect(r3.pairings).toHaveLength(3);
      }
    } finally {
      await driver.deleteTournament(id);
    }
  });

  test("an open round's bye (result byte 0) imports as a full-point bye; the round still completes", async ({
    driver,
    request,
  }) => {
    const { id } = await importSwt(driver, request, "swiss-in-progress-open-bye.swt");
    try {
      expect(await driver.getTournament(id)).toMatchObject({ status: "IN_PROGRESS", rounds: 3 });
      const players = await driver.getPlayers(id);
      expect(players).toHaveLength(5);
      expect(players.some((p) => /spielfrei/i.test(p.name))).toBe(false);

      expect(boards(await driver.getRound(id, 1))).toEqual(["1-2 WHITE_WIN", "3-4 DRAW", "5-- BYE"]);
      const r2 = await driver.getRound(id, 2);
      expect(r2.status).not.toBe("COMPLETED");
      expect(boards(r2)).toEqual(["5-1 NOT_PLAYED", "3-2 NOT_PLAYED", "4-- BYE"]);
      // Standings count completed rounds only: the open round's bye (like a
      // generated round's bye) scores once the round completes.
      expect(await scoresByName(driver, id)).toEqual({
        Crafted1: 1, Crafted2: 0, Crafted3: 0.5, Crafted4: 0.5, Crafted5: 1,
      });

      const games = (r2.pairings ?? []).filter((p) => p.blackPlayerId).sort((a, b) => a.boardNumber - b.boardNumber);
      await driver.submitResults(id, 2, [
        { pairingId: games[0].id, result: "WHITE_WIN" },
        { pairingId: games[1].id, result: "BLACK_WIN" },
      ]);
      const after = await driver.getRound(id, 2);
      expect(after.status).toBe("COMPLETED");
      expect(boards(after)).toEqual(["5-1 WHITE_WIN", "3-2 BLACK_WIN", "4-- BYE"]);
      expect(await scoresByName(driver, id)).toEqual({
        Crafted1: 1, Crafted2: 1, Crafted3: 0.5, Crafted4: 1.5, Crafted5: 2,
      });
    } finally {
      await driver.deleteTournament(id);
    }
  });

  test("a team file imports as a team tournament with its teams, rosters, matches and team standings", async ({
    driver,
    request,
  }) => {
    const file = "wvmm-u10.swt";
    const expected = EXPECTATIONS[file] as unknown as SwtTeamExpectation;
    const { id, warnings } = await importSwt(driver, request, file, FIXTURES);
    try {
      expect(warnings.map((w) => w.code).sort()).toEqual([...expected.warningCodes].sort());
      expect(await driver.getTournament(id)).toMatchObject({
        type: expected.type,
        status: expected.status,
        rounds: expected.rounds,
        boardCount: expected.boardCount,
        colorForHome: expected.colorForHome,
      });
      expect(expected.type).toBe("SWISS_TEAM");
      expect(expected.status).toBe("COMPLETED");

      const players = await driver.getPlayers(id);
      expect(players).toHaveLength(expected.players);
      const label = new Map(players.map((p) => [p.id, p.name.split(",")[0]]));

      const teams = await driver.getTeams(id);
      expect(teams).toHaveLength(expected.teams);
      const rosters = Object.fromEntries(
        teams.map((t) => [
          t.name,
          t.members
            .slice()
            .sort((a, b) => a.boardNumber - b.boardNumber)
            .map((m) => label.get(m.playerId)),
        ]),
      );
      expect(rosters).toEqual(expected.rosters);

      for (let r = 1; r <= expected.rounds; r++) {
        const round = await driver.getRound(id, r);
        expect(round.status, `round ${r}`).toBe("COMPLETED");
        const matches = (round.teamPairings ?? []).map((m) => `${m.homeTeam.name}-${m.awayTeam?.name ?? null}`);
        expect(matches.sort(), `round ${r}`).toEqual(
          expected.matches[String(r)].map((m) => `${m.home}-${m.away}`).sort(),
        );
      }

      // The scoring system is read from the file's stored team ranks (only
      // 2-1-0 match points fit them): no TEAM_SCORING_DEFAULTS warning, and the
      // standings equal the file's without touching the settings.
      expect(warnings.map((w) => w.code)).not.toContain("TEAM_SCORING_DEFAULTS");
      expect((await driver.getTournament(id)).pairingsAccordingTo).toBe("MATCH_POINTS_2_1_0");
      expect(await teamStandings(driver, id)).toEqual(expected.standings);
    } finally {
      await driver.deleteTournament(id);
    }
  });

  // A team tournament in progress: the open-round encoding of a team file is
  // inferred, never seen in a real SwissChess file, so this path is checked live.
  test("a team file in progress imports IN_PROGRESS, its open round takes board results and completes", async ({
    driver,
    request,
  }) => {
    const { id, warnings } = await importSwt(driver, request, "swiss-team-in-progress.swt");
    try {
      expect(warnings.map((w) => w.code)).toContain("INFERRED_TEAM_ENCODING");
      // An unranked file in progress: 2-1-0 match points assumed and warned about.
      expect(warnings.map((w) => w.code)).toContain("TEAM_SCORING_DEFAULTS");
      expect(await driver.getTournament(id)).toMatchObject({
        type: "SWISS_TEAM",
        pairingsAccordingTo: "MATCH_POINTS_2_1_0",
        status: "IN_PROGRESS",
        rounds: 3,
        boardCount: 2,
      });
      expect(await driver.getPlayers(id)).toHaveLength(9);
      expect(await driver.getTeams(id)).toHaveLength(4);

      const r1 = await driver.getRound(id, 1);
      expect(r1.status).toBe("COMPLETED");
      expect(teamBoards(r1)).toEqual([
        ["Crafted Team 1-Crafted Team 2", ["3-1 BLACK_WIN", "2-4 DRAW"]],
        ["Crafted Team 3-Crafted Team 4", ["8-6 WHITE_WIN", "7-9 WHITE_WIN"]],
      ]);

      const r2 = await driver.getRound(id, 2);
      expect(r2.status).not.toBe("COMPLETED");
      // Team 2 seats its reserve (roster place 3) on board 2.
      expect(teamBoards(r2)).toEqual([
        ["Crafted Team 1-Crafted Team 3", ["6-1 NOT_PLAYED", "2-7 NOT_PLAYED"]],
        ["Crafted Team 2-Crafted Team 4", ["8-3 NOT_PLAYED", "5-9 NOT_PLAYED"]],
      ]);
      // 2-1-0 match points after round 1: 1-2 won by Team 1, 3-4 drawn.
      expect(await teamStandings(driver, id)).toEqual({
        "Crafted Team 1": { matchPoints: 2, boardPoints: 1.5 },
        "Crafted Team 2": { matchPoints: 0, boardPoints: 0.5 },
        "Crafted Team 3": { matchPoints: 1, boardPoints: 1 },
        "Crafted Team 4": { matchPoints: 1, boardPoints: 1 },
      });

      // Round 2: 1-3 ends 1-1, 2-4 ends 2-0.
      const results = { "6-1": "WHITE_WIN", "2-7": "WHITE_WIN", "8-3": "BLACK_WIN", "5-9": "WHITE_WIN" } as Record<string, string>;
      const n = (p: { name: string } | null | undefined) => (p ? p.name.split(",")[0].replace(/^Crafted/, "") : "-");
      const entries = (r2.teamPairings ?? []).flatMap((m) =>
        m.boardPairings.map((b) => ({ boardPairingId: b.id, result: results[`${n(b.whitePlayer)}-${n(b.blackPlayer)}`] })),
      );
      expect(entries.every((e) => e.result)).toBe(true);
      await driver.submitBoardResults(id, 2, entries);

      const after = await driver.getRound(id, 2);
      expect(after.status).toBe("COMPLETED");
      expect(teamBoards(after)).toEqual([
        ["Crafted Team 1-Crafted Team 3", ["6-1 WHITE_WIN", "2-7 WHITE_WIN"]],
        ["Crafted Team 2-Crafted Team 4", ["8-3 BLACK_WIN", "5-9 WHITE_WIN"]],
      ]);
      expect((await driver.getTournament(id)).status).toBe("IN_PROGRESS");
      // 1-2 won by Team 1, 3-4 drawn, 1-3 drawn, 2-4 won by Team 2.
      expect(await teamStandings(driver, id)).toEqual({
        "Crafted Team 1": { matchPoints: 3, boardPoints: 2.5 },
        "Crafted Team 2": { matchPoints: 2, boardPoints: 2.5 },
        "Crafted Team 3": { matchPoints: 2, boardPoints: 2 },
        "Crafted Team 4": { matchPoints: 1, boardPoints: 1 },
      });
    } finally {
      await driver.deleteTournament(id);
    }
  });
});
