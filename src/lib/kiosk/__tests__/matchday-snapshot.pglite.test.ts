/**
 * Team leagues, Phase 6 item 8: the kiosk's match day of a league division
 * (`getMatchDaySnapshot`) on a real Prisma client over PGlite (the offline
 * profile's client, every migration applied, a throwaway data directory) —
 * so the snapshot also holds for a division the offline binary keeps.
 *
 * One division of a league season in league mode, four teams, three rounds:
 * round 1 COMPLETED; round 2 IN_PROGRESS — A–C played and reported by a
 * captain (ENTERED, awaiting approval), B–D built from both lineups, not
 * played yet; round 3 PAIRED, no lineups in. Pinned: the round on show, the
 * held / unconfirmed rule per `leagueReleaseResults`, the names per
 * `leagueReleaseLineups`, no personal data in the JSON, and the variants of
 * a tournament outside a league season and of a division without rounds.
 * Beside it, the kiosk team table of the same division carries the league
 * fields of the public division table (`leagueDivision`, withdrawn rows),
 * and the same tournament outside a league season does not.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-kiosk-matchday-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { getMatchDaySnapshot, loadMatchDayRoundNumber } = await import("@/lib/kiosk/matchday-snapshot");
const { getStandingsSnapshot } = await import("@/lib/kiosk/standings-snapshot");

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

type Result = "WHITE_WIN" | "BLACK_WIN" | "DRAW" | "NOT_PLAYED";

let divisionId = "";
let ownerId = "";
let bdMatchId = "";
let acMatchId = "";
const team: Record<string, { id: string; players: string[] }> = {};

async function match(
  roundId: string,
  matchNumber: number,
  home: string,
  away: string,
  results: Result[] | null,
  extra: Record<string, unknown> = {},
) {
  const tp = await db.teamPairing.create({
    data: { roundId, matchNumber, homeTeamId: team[home].id, awayTeamId: team[away].id, ...extra },
  });
  if (!results) return tp.id;
  let homeScore = 0;
  let awayScore = 0;
  for (const [i, result] of results.entries()) {
    const homeWhite = i === 0;
    await db.boardPairing.create({
      data: {
        teamPairingId: tp.id,
        boardNumber: i + 1,
        whitePlayerId: homeWhite ? team[home].players[i] : team[away].players[i],
        blackPlayerId: homeWhite ? team[away].players[i] : team[home].players[i],
        whiteIsHome: homeWhite,
        result,
      },
    });
    const w = result === "WHITE_WIN" ? 1 : result === "DRAW" ? 0.5 : 0;
    const b = result === "BLACK_WIN" ? 1 : result === "DRAW" ? 0.5 : 0;
    if (result === "NOT_PLAYED") continue;
    homeScore += homeWhite ? w : b;
    awayScore += homeWhite ? b : w;
  }
  await db.teamPairing.update({ where: { id: tp.id }, data: { homeScore, awayScore } });
  return tp.id;
}

beforeAll(async () => {
  const owner = await db.user.create({ data: { email: "director@league.test", name: "Director", role: "ARBITER" } });
  ownerId = owner.id;
  const event = await db.event.create({
    data: { name: "League 2026/27", publicSlug: "league-matchday", createdById: owner.id, kind: "LEAGUE_SEASON" },
  });
  const t = await db.tournament.create({
    data: {
      name: "Division A",
      publicSlug: "division-matchday",
      type: "RR_TEAM",
      rounds: 3,
      boardCount: 2,
      createdById: owner.id,
      eventId: event.id,
      status: "IN_PROGRESS",
      visibility: "PUBLISHED",
      leagueLineups: true,
      leagueReleaseResults: false,
      leagueReleaseLineups: false,
    },
  });
  divisionId = t.id;
  let rank = 0;
  for (const name of ["A", "B", "C", "D"]) {
    const tm = await db.team.create({ data: { tournamentId: divisionId, name: `Team ${name}`, startingRank: ++rank } });
    const players: string[] = [];
    for (const board of [1, 2]) {
      const p = await db.player.create({
        data: {
          tournamentId: divisionId,
          name: `Player ${name}${board}`,
          title: board === 1 ? "FM" : null,
          ratingNational: 2000 - rank * 10 - board,
          startingRank: rank * 10 + board,
          // Personal data the snapshot must never carry.
          email: `${name.toLowerCase()}${board}@private.test`,
          fideId: `FIDE-${name}${board}`,
          nationalId: `NAT-${name}${board}`,
          pkz: `PKZ-${name}${board}`,
          dwzIndex: 900 + rank * 10 + board,
          birthDate: new Date("1987-06-05T00:00:00.000Z"),
          ...(name === "A" && board === 1 ? { userId: owner.id } : {}),
        },
      });
      await db.teamMember.create({ data: { teamId: tm.id, playerId: p.id, boardNumber: board } });
      players.push(p.id);
    }
    team[name] = { id: tm.id, players };
  }
  const round = (roundNumber: number, status: "PAIRED" | "IN_PROGRESS" | "COMPLETED") =>
    db.round.create({ data: { tournamentId: divisionId, roundNumber, status } });
  const r1 = await round(1, "COMPLETED");
  await match(r1.id, 1, "A", "B", ["WHITE_WIN", "BLACK_WIN"]);
  await match(r1.id, 2, "C", "D", ["DRAW", "DRAW"]);
  const r2 = await round(2, "IN_PROGRESS");
  acMatchId = await match(r2.id, 1, "A", "C", ["WHITE_WIN", "BLACK_WIN"], {
    reportStatus: "ENTERED",
    scheduledAt: new Date("2027-01-17T09:00:00.000Z"),
    clubRemark: "Entrance via the garden",
    directorRemark: "SECRET-DIRECTOR-NOTE",
  });
  bdMatchId = await match(r2.id, 2, "B", "D", ["NOT_PLAYED", "NOT_PLAYED"]);
  const r3 = await round(3, "PAIRED");
  await match(r3.id, 1, "A", "D", null);
  await match(r3.id, 2, "B", "C", null);
}, 120_000);

async function setDivision(data: { leagueReleaseResults?: boolean; leagueReleaseLineups?: boolean }) {
  await db.tournament.update({ where: { id: divisionId }, data });
}

async function matchDay(round?: number) {
  const snap = await getMatchDaySnapshot(divisionId, round);
  if (snap.variant !== "matchday") throw new Error(`variant ${snap.variant}`);
  return snap;
}

describe("the kiosk match day of a league division", () => {
  afterEach(async () => {
    await setDivision({ leagueReleaseResults: false, leagueReleaseLineups: false });
    await db.teamPairing.update({ where: { id: bdMatchId }, data: { postponedFrom: null } });
  });

  it("shows the round being played: the first open round with a match still to play", async () => {
    const snap = await matchDay();
    expect(snap.round).toBe(2);
    expect(snap.roundStatus).toBe("IN_PROGRESS");
    expect(snap.availableRounds.map((r) => r.roundNumber)).toEqual([1, 2, 3]);
    expect(snap.matches.map((m) => [m.home.name, m.away?.name])).toEqual([
      ["Team A", "Team C"],
      ["Team B", "Team D"],
    ]);
    expect(snap.date).toBe("2027-01-17T09:00:00.000Z");
    // Review m2: the kiosk header names the same round (round 3 is paired too).
    expect(await loadMatchDayRoundNumber(divisionId)).toBe(2);
  });

  it("a round left open only by a postponed match does not hold the screen", async () => {
    await db.teamPairing.update({ where: { id: bdMatchId }, data: { postponedFrom: new Date("2027-01-17T09:00:00.000Z") } });
    // Final review: while the division holds captain results back, A–C's
    // entry is open on the public kiosk — round 2 is still being played.
    expect((await matchDay()).round).toBe(2);
    expect(await loadMatchDayRoundNumber(divisionId)).toBe(2);
    await setDivision({ leagueReleaseResults: true });
    const snap = await matchDay();
    expect(snap.round).toBe(3);
    expect(await loadMatchDayRoundNumber(divisionId)).toBe(3);
    // Round 3: no lineups in yet — no boards, no names.
    expect(snap.matches.every((m) => m.boards.length === 0)).toBe(true);
  });

  it("?round= shows a paired round of the stage", async () => {
    const snap = await matchDay(1);
    expect(snap.round).toBe(1);
    expect(snap.matches.map((m) => [m.homeScore, m.awayScore])).toEqual([
      [2, 0],
      [1, 1],
    ]);
    expect(snap.matches[0].boards[0].home?.name).toBe("Player A1");
  });

  it("leagueReleaseResults off: the captain's result is held back — no score, no board result, no names", async () => {
    const snap = await matchDay();
    const ac = snap.matches.find((m) => m.id === acMatchId)!;
    expect(ac.report).toBe("held");
    expect([ac.homeScore, ac.awayScore]).toEqual([null, null]);
    expect(ac.boards.every((b) => b.result === null && b.homePoints === null)).toBe(true);
    expect(ac.lineupsPublic).toBe(false);
    expect(ac.boards.every((b) => b.home === null && b.away === null)).toBe(true);
    const json = JSON.stringify(snap);
    for (const name of ["Player A1", "Player C1", "Player B1", "Player D1"]) expect(json).not.toContain(name);
  });

  it("leagueReleaseResults on: the captain's result is shown and marked unconfirmed, the names come with it", async () => {
    await setDivision({ leagueReleaseResults: true });
    const snap = await matchDay();
    const ac = snap.matches.find((m) => m.id === acMatchId)!;
    expect(ac.report).toBe("unconfirmed");
    expect([ac.homeScore, ac.awayScore]).toEqual([2, 0]);
    expect(ac.boards.map((b) => [b.home?.name, b.away?.name, b.homePoints, b.awayPoints])).toEqual([
      ["Player A1", "Player C1", 1, 0],
      ["Player A2", "Player C2", 1, 0],
    ]);
    // B–D: both lineups in, nothing played, lineups not released: no names yet.
    const bd = snap.matches.find((m) => m.id === bdMatchId)!;
    expect(bd.report).toBeNull();
    expect(bd.lineupsPublic).toBe(false);
    expect(bd.boards.every((b) => b.home === null && b.away === null)).toBe(true);
  });

  it("leagueReleaseLineups on: the names are public once both lineups are in", async () => {
    await setDivision({ leagueReleaseLineups: true });
    const snap = await matchDay();
    const bd = snap.matches.find((m) => m.id === bdMatchId)!;
    expect(bd.lineupsPublic).toBe(true);
    expect(bd.boards.map((b) => [b.home?.name, b.away?.name])).toEqual([
      ["Player B1", "Player D1"],
      ["Player B2", "Player D2"],
    ]);
    expect(bd.boards[0].home?.title).toBe("FM");
  });

  it("no e-mail, birth date, identity key, user id or director's note in the JSON", async () => {
    await setDivision({ leagueReleaseResults: true, leagueReleaseLineups: true });
    for (const round of [undefined, 1]) {
      const json = JSON.stringify(await matchDay(round));
      expect(json).toContain("Player A1");
      for (const key of ["email", "birthDate", "fideId", "nationalId", "pkz", "dwzIndex", "userId", "directorRemark\":\""]) {
        expect(json).not.toContain(key);
      }
      for (const value of ["@private.test", "FIDE-", "NAT-", "PKZ-", "1987-06-05", "SECRET-DIRECTOR-NOTE", ownerId]) {
        expect(json).not.toContain(value);
      }
      if (round === undefined) expect(json).toContain("Entrance via the garden");
    }
  });
});

describe("the kiosk match day outside a league division", () => {
  it("a team tournament outside a league season: unsupported", async () => {
    const t = await db.tournament.create({
      data: { name: "Club Cup", publicSlug: "club-cup", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: ownerId, visibility: "PUBLISHED" },
    });
    const snap = await getMatchDaySnapshot(t.id);
    expect(snap.variant).toBe("unsupported");
    expect(Object.keys(snap).sort()).toEqual(["tournamentName", "tournamentType", "updatedAt", "variant"]);
  });

  it("a division without a paired round: empty", async () => {
    const t = await db.tournament.findUniqueOrThrow({ where: { id: divisionId }, select: { eventId: true } });
    const fresh = await db.tournament.create({
      data: { name: "Division B", publicSlug: "division-b", type: "RR_TEAM", rounds: 3, boardCount: 2, createdById: ownerId, eventId: t.eventId, visibility: "PUBLISHED" },
    });
    expect((await getMatchDaySnapshot(fresh.id)).variant).toBe("empty");
  });
});

describe("the kiosk team table of a league division (Phase 6 item 8)", () => {
  afterEach(async () => {
    await db.team.update({ where: { id: team.D.id }, data: { active: true } });
  });

  it("marks the table as a division's and a withdrawn team's row", async () => {
    await db.team.update({ where: { id: team.D.id }, data: { active: false } });
    const snap = await getStandingsSnapshot(divisionId);
    if (snap.variant !== "team") throw new Error(`variant ${snap.variant}`);
    expect(snap.leagueDivision).toBe(true);
    expect(snap.rows.filter((r) => r.withdrawn).map((r) => r.teamId)).toEqual([team.D.id]);
    expect(JSON.stringify(snap)).not.toContain("@private.test");
  });

  it("outside a league season: neither field", async () => {
    const t = await db.tournament.findUniqueOrThrow({ where: { id: divisionId }, select: { eventId: true } });
    await db.tournament.update({ where: { id: divisionId }, data: { eventId: null } });
    await db.team.update({ where: { id: team.D.id }, data: { active: false } });
    try {
      const snap = await getStandingsSnapshot(divisionId);
      if (snap.variant !== "team") throw new Error(`variant ${snap.variant}`);
      expect(snap).not.toHaveProperty("leagueDivision");
      expect(snap.rows.some((r) => "withdrawn" in r)).toBe(false);
    } finally {
      await db.tournament.update({ where: { id: divisionId }, data: { eventId: t.eventId } });
    }
  });
});
