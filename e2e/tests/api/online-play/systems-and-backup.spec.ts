/**
 * Online play (docs/plans/online-play.md) across tournament systems — a
 * Swiss team round, a knockout round feeding the next — and the backup round
 * trip of a saved game ("Saved games").
 */
import { test, expect } from "../../../fixtures/base";
import { TournamentBuilder } from "../../../data/tournament-builder";
import {
  BASE_URL,
  boardsOf,
  createOnlineTournament,
  playLine,
  portalCookie,
  SCHOLARS_MATE,
  startRoundOk,
  Visitor,
} from "../../../helpers/online-play";

test.describe("Online play — tournament systems", () => {
  test("Swiss team, 2 boards: a checkmate and an agreed draw make the match score", async ({ driver }) => {
    const t = await createOnlineTournament(driver, {
      builder: new TournamentBuilder().swissTeam(2).withRounds(3),
      teams: { count: 4, boards: 2 },
    });
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 4);
    const match = round.teamPairings!.find((tp) => tp.awayTeam)!;
    const [board1, board2] = [...match.boardPairings].sort((a, b) => a.boardNumber - b.boardNumber);

    const seats = async (bp: { whitePlayerId: string; blackPlayerId: string | null }) => {
      const white = t.visitor(bp.whitePlayerId);
      const black = t.visitor(bp.blackPlayerId!);
      const mine = await white.mine();
      expect(mine.status, mine.text).toBe(200);
      expect(mine.body.games[0].seat).toBe("WHITE");
      return { white, black, gameId: mine.body.games[0].id };
    };
    const g1 = await seats(board1);
    const g2 = await seats(board2);

    const mate = await playLine(g1.white, g1.black, g1.gameId, SCHOLARS_MATE);
    expect(mate).toMatchObject({ termination: "CHECKMATE", result: "WHITE_WIN" });
    await playLine(g2.white, g2.black, g2.gameId, ["d2d4"]);
    expect((await g2.black.action(g2.gameId, "offer-draw")).status).toBe(200);
    const draw = await g2.white.action(g2.gameId, "accept-draw");
    expect(draw.body.game).toMatchObject({ termination: "AGREED", result: "DRAW" });

    const after = await driver.getRound(t.id, 1);
    const m = after.teamPairings!.find((tp) => tp.id === match.id)!;
    const results = Object.fromEntries(m.boardPairings.map((bp) => [bp.id, bp.result]));
    expect(results[board1.id]).toBe("WHITE_WIN");
    expect(results[board2.id]).toBe("DRAW");
    // The match score: board 1's winner's team scored 1 + ½, the other ½.
    const homeIds = new Set(
      (await driver.getTeams(t.id)).find((tm) => tm.id === match.homeTeam.id)!.members.map((mm) => mm.playerId),
    );
    const homeWonBoard1 = homeIds.has(board1.whitePlayerId);
    const score = m as unknown as { homeScore: number; awayScore: number };
    expect({ home: score.homeScore, away: score.awayScore }).toEqual({
      home: homeWonBoard1 ? 1.5 : 0.5,
      away: homeWonBoard1 ? 0.5 : 1.5,
    });
  });

  test("knockout, one game per match: the online winners advance to round 2", async ({ driver }) => {
    const t = await createOnlineTournament(driver, {
      builder: new TournamentBuilder().knockout({ bracketFormat: "SINGLE_ELIMINATION", gamesPerMatch: 1 }).withRounds(2),
      players: 4,
    });
    await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    // The knockout POST answers without pairings: read the round back.
    const [b1, b2] = await boardsOf(driver, t, 1);
    expect(b1.gameId && b2.gameId).toBeTruthy();

    await playLine(b1.white, b1.black, b1.gameId, ["e2e4", "e7e5"]);
    expect((await b1.white.action(b1.gameId, "resign")).body.game.result).toBe("BLACK_WIN");
    const mate = await playLine(b2.white, b2.black, b2.gameId, SCHOLARS_MATE);
    expect(mate.result).toBe("WHITE_WIN");
    expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");

    await driver.generateRound(t.id);
    const r2 = await driver.getRound(t.id, 2);
    const final = r2.pairings!.find((p) => p.blackPlayerId)!;
    expect(new Set([final.whitePlayerId, final.blackPlayerId])).toEqual(new Set([b1.blackId, b2.whiteId]));
    // Round 2 is playable online too.
    await startRoundOk(driver, t.id, 2, 1);
  });
});

test.describe("Online play — backup round trip", () => {
  test("a finished game survives export + import: listed for the player, replayable, mirrored", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [board] = await boardsOf(driver, t, round);
    await playLine(board.white, board.black, board.gameId, SCHOLARS_MATE);

    const backup = await driver.exportBackup(t.id);
    expect(JSON.stringify(backup)).toContain("onlineGame");
    const imported = await driver.importBackup(backup);
    expect(imported.id).not.toBe(t.id);
    const copy = await driver.getTournament(imported.id);
    expect(copy.onlinePlay).toBe(true);
    const slug = String(copy.publicSlug);

    const email = t.emails.get(board.whiteId)!;
    const white = new Visitor(slug, portalCookie(imported.id, email), email);
    const mine = await white.mine();
    expect(mine.status, mine.text).toBe(200);
    expect(mine.body.games).toHaveLength(1);
    const entry = mine.body.games[0];
    expect(entry).toMatchObject({ seat: "WHITE", status: "FINISHED", result: "WHITE_WIN", roundNumber: 1 });
    expect(entry.id).not.toBe(board.gameId);

    const game = await white.game(entry.id);
    expect(game.status).toBe(200);
    expect(game.body.game.moves).toEqual(SCHOLARS_MATE);
    expect(game.body.game.termination).toBe("CHECKMATE");

    const snap = await fetch(`${BASE_URL}/api/public/tournaments/${slug}/broadcast/snapshot`, {
      headers: { Accept: "application/json" },
    });
    expect(snap.status).toBe(200);
    const games = (await snap.json()).games as { status: string; resultTag: string | null }[];
    expect(games.some((g) => g.status === "FINISHED" && g.resultTag === "1-0")).toBe(true);
  });
});
