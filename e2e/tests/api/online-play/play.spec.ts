/**
 * Online play (docs/plans/online-play.md): a game played through the player
 * routes — the result reaches the round, the standings, the audit log, the
 * public broadcast mirror and the PGN — and the refusals of the move,
 * action and read routes.
 */
import { test, expect } from "../../../fixtures/base";
import { getAuditEvents } from "../../../helpers/db-admin";
import {
  boardsOf,
  createOnlineTournament,
  pairingResult,
  playLine,
  SCHOLARS_MATE,
  startRound,
  startRoundOk,
} from "../../../helpers/online-play";

test.describe("Online play — a game through the player routes", () => {
  test("scholar's mate: seats, result, standings, audit, broadcast mirror and PGN", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [board, board2] = await boardsOf(driver, t, round);

    // Both players see their game with the right seat.
    const whiteMine = await board.white.mine();
    expect(whiteMine.status, whiteMine.text).toBe(200);
    expect(whiteMine.body.games).toHaveLength(1);
    expect(whiteMine.body.games[0]).toMatchObject({ id: board.gameId, seat: "WHITE", status: "ACTIVE", roundNumber: 1 });
    const blackMine = await board.black.mine();
    expect(blackMine.body.games[0]).toMatchObject({ id: board.gameId, seat: "BLACK" });

    const seen = await board.black.game(board.gameId);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ seat: "BLACK", chatEnabled: true });
    expect(seen.body.game).toMatchObject({ status: "ACTIVE", moves: [] });

    // An anonymous visitor cannot fetch the PGN of a running game.
    expect((await t.anonymous().pgn(board.gameId)).status).toBe(403);

    const last = await playLine(board.white, board.black, board.gameId, SCHOLARS_MATE);
    expect(last).toMatchObject({ status: "FINISHED", termination: "CHECKMATE", result: "WHITE_WIN" });
    expect(last.moves).toEqual(SCHOLARS_MATE);

    // The result went through the result entry (settled in the move request).
    expect(await pairingResult(driver, t.id, 1, board.pairingId)).toBe("WHITE_WIN");
    // The standings count completed rounds: finish the other board too (Black resigns).
    expect((await board2.black.action(board2.gameId, "resign")).status).toBe(200);
    expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");
    const standings = await driver.getStandings(t.id);
    expect(standings.find((s) => s.playerId === board.whiteId)?.score).toBe(1);
    expect(standings.find((s) => s.playerId === board.blackId)?.score).toBe(0);
    const audits = await getAuditEvents(t.id, "RESULT_ENTERED");
    expect(audits.length).toBeGreaterThanOrEqual(1);
    expect(audits.some((a) => a.actorKind === "SYSTEM" || a.actorLabel === "online-play")).toBe(true);

    // The public mirror: the broadcast snapshot and the PGN download.
    const anon = t.anonymous();
    const snap = await anon.raw<{ games: { status: string; resultTag: string | null; venueBoard: number; white: string }[] }>(
      "GET",
      "broadcast/snapshot",
    );
    expect(snap.status, snap.text).toBe(200);
    const mirrored = snap.body.games.find((g) => g.venueBoard === 1);
    expect(mirrored).toMatchObject({ status: "FINISHED", resultTag: "1-0" });
    const all = await anon.raw("GET", "games.pgn");
    expect(all.status).toBe(200);
    expect(all.text).toContain("Qxf7#");
    expect(all.text).toContain('[Result "1-0"]');

    // The game's PGN: for its player, and for anyone now that it is over.
    const own = await board.white.pgn(board.gameId);
    expect(own.status).toBe(200);
    expect(own.headers.get("content-type")).toContain("application/x-chess-pgn");
    expect(own.text).toContain("Qxf7#");
    expect(own.text).toContain("%clk");
    const pub = await anon.pgn(board.gameId);
    expect(pub.status).toBe(200);
    expect(pub.text).toContain("Qxf7#");
    // And the finished game itself, for anyone.
    const over = await anon.game(board.gameId);
    expect(over.status).toBe(200);
    expect(over.body.seat).toBeNull();
  });

  test("refusals: turn, legality, format, seat, other tournament, game over", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const other = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await driver.generateRound(other.id);
    await startRoundOk(driver, t.id, 1, 2);
    await startRoundOk(driver, other.id, 1, 2);
    const [board, board2] = await boardsOf(driver, t, round);
    const [foreign] = await boardsOf(driver, other, 1);

    // Black first: not Black's turn.
    const wrongSeat = await board.black.move(board.gameId, "e7e5");
    expect(wrongSeat.status).toBe(409);
    expect(wrongSeat.body.code).toBe("NOT_YOUR_TURN");
    // Illegal move.
    const illegal = await board.white.move(board.gameId, "e2e5");
    expect(illegal.status).toBe(409);
    expect(illegal.body.code).toBe("ILLEGAL_MOVE");
    // Malformed uci → 400.
    for (const uci of ["e2-e4", "z9z9", "", 42, "e2e4qq"]) {
      const bad = await board.white.move(board.gameId, uci);
      expect(bad.status, `uci ${JSON.stringify(uci)}`).toBe(400);
    }
    // Anonymous on a running game: 403 NO_SEAT on GET, move and stream.
    const anon = t.anonymous();
    const anonGet = await anon.game(board.gameId);
    expect(anonGet.status).toBe(403);
    expect(anonGet.body.code).toBe("NO_SEAT");
    const anonMove = await anon.move(board.gameId, "e2e4");
    expect(anonMove.status).toBe(403);
    expect(anonMove.body.code).toBe("NO_SEAT");
    const anonStream = await anon.openStream(board.gameId);
    expect(anonStream.status).toBe(403);
    anonStream.close();
    // A player of the tournament who is not in this game.
    const stranger = board2.white;
    expect((await stranger.game(board.gameId)).status).toBe(403);
    const strangerMove = await stranger.move(board.gameId, "e2e4");
    expect(strangerMove.status).toBe(403);
    expect(strangerMove.body.code).toBe("NO_SEAT");
    // A game id of another tournament: 404, also for its own player through this slug.
    expect((await board.white.game(foreign.gameId)).status).toBe(404);
    expect((await board.white.move(foreign.gameId, "e2e4")).status).toBe(404);
    const crossSlug = await foreign.white.raw("GET", `/api/public/tournaments/${t.slug}/online/games/${foreign.gameId}`);
    expect(crossSlug.status).toBe(404);
    expect((await board.white.game("does-not-exist")).status).toBe(404);

    // Moves after the game ended.
    const res = await board.white.action(board.gameId, "resign");
    expect(res.status).toBe(200);
    const late = await board.black.move(board.gameId, "e7e5");
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("GAME_OVER");
    const lateAction = await board.black.action(board.gameId, "offer-draw");
    expect(lateAction.status).toBe(409);
    expect(lateAction.body.code).toBe("GAME_OVER");
  });

  test("online play off: the player routes are 404 and the start is refused", async ({ driver }) => {
    const t = await createOnlineTournament(driver, { onlinePlay: false });
    const round = await driver.generateRound(t.id);
    const pairing = round.pairings!.find((p) => p.blackPlayerId)!;
    const player = t.visitor(pairing.whitePlayerId);
    expect((await player.mine()).status).toBe(404);
    expect((await player.game("any")).status).toBe(404);
    expect((await player.move("any", "e2e4")).status).toBe(404);
    const start = await startRound(driver, t.id, 1);
    expect(start.status).toBe(409);
    expect((start.body as { code: string }).code).toBe("ONLINE_PLAY_OFF");
  });

  test("draw by agreement and resignation write their results; decline clears the offer", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [b1, b2] = await boardsOf(driver, t, round);

    // Board 1: offer, decline (offer cleared), offer again, accept.
    await playLine(b1.white, b1.black, b1.gameId, ["e2e4", "e7e5"]);
    const offer = await b1.white.action(b1.gameId, "offer-draw");
    expect(offer.status).toBe(200);
    expect(offer.body.game.drawOfferBy).toBe("WHITE");
    // Accepting one's own offer is refused.
    const ownAccept = await b1.white.action(b1.gameId, "accept-draw");
    expect(ownAccept.status).toBe(409);
    expect(ownAccept.body.code).toBe("NO_DRAW_OFFER");
    const decline = await b1.black.action(b1.gameId, "decline-draw");
    expect(decline.status).toBe(200);
    expect(decline.body.game.drawOfferBy).toBeNull();
    expect((await b1.white.game(b1.gameId)).body.game.drawOfferBy).toBeNull();
    expect((await b1.white.action(b1.gameId, "offer-draw")).status).toBe(200);
    const accept = await b1.black.action(b1.gameId, "accept-draw");
    expect(accept.status).toBe(200);
    expect(accept.body.game).toMatchObject({ status: "FINISHED", termination: "AGREED", result: "DRAW" });
    expect(await pairingResult(driver, t.id, 1, b1.pairingId)).toBe("DRAW");

    // Board 2: Black resigns after one move each.
    await playLine(b2.white, b2.black, b2.gameId, ["d2d4", "d7d5"]);
    const resign = await b2.black.action(b2.gameId, "resign");
    expect(resign.status).toBe(200);
    expect(resign.body.game).toMatchObject({ status: "FINISHED", termination: "RESIGN", result: "WHITE_WIN" });
    expect(await pairingResult(driver, t.id, 1, b2.pairingId)).toBe("WHITE_WIN");

    // Both boards decided: the round is completed.
    expect((await driver.getRound(t.id, 1)).status).toBe("COMPLETED");
  });
});
