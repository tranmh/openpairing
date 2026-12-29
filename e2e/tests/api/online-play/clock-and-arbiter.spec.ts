/**
 * Online play (docs/plans/online-play.md): the server clock (flag fall by
 * the sweeper) and the arbiter's controls of a game.
 */
import { test, expect } from "../../../fixtures/base";
import {
  arbiterOverview,
  boardsOf,
  control,
  createOnlineTournament,
  pairingResult,
  playLine,
  pollUntil,
  startRound,
  startRoundOk,
  type Board,
  type OnlineTournament,
} from "../../../helpers/online-play";
import type { TournamentDriver } from "../../../drivers/tournament-driver";

/** Waits until the sweeper (1 s tick) has finished the game; returns its view. */
async function waitFinished(board: Board) {
  return pollUntil(async () => {
    const res = await board.white.game(board.gameId);
    return res.body.game?.status === "FINISHED" ? res.body.game : null;
  }, 10_000);
}

async function started(driver: TournamentDriver): Promise<{ t: OnlineTournament; boards: Board[] }> {
  // 1+0 is the shortest time control; set-clocks shortens it further.
  const t = await createOnlineTournament(driver, { baseMinutes: 1, incrementSeconds: 0 });
  const round = await driver.generateRound(t.id);
  await startRoundOk(driver, t.id, 1, 2);
  return { t, boards: await boardsOf(driver, t, round) };
}

test.describe("Online play — the clock", () => {
  test("White never moves: the flag is a no-show, Black wins by forfeit", async ({ driver }) => {
    const { t, boards } = await started(driver);
    const [board] = boards;
    const set = await control(driver, t.id, board.gameId, { action: "set-clocks", whiteMs: 1500, blackMs: 60_000 });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    const game = await waitFinished(board);
    expect(game).toMatchObject({ termination: "NO_SHOW", result: "BLACK_WIN_FORFEIT" });
    expect(game.whiteMs).toBeLessThanOrEqual(0 + 50);
    await pollUntil(async () => (await pairingResult(driver, t.id, 1, board.pairingId)) === "BLACK_WIN_FORFEIT", 10_000);
  });

  test("after both moved, a flag is a timeout with a normal win", async ({ driver }) => {
    const { t, boards } = await started(driver);
    const [, board] = boards;
    await playLine(board.white, board.black, board.gameId, ["e2e4", "e7e5"]);
    const set = await control(driver, t.id, board.gameId, { action: "set-clocks", whiteMs: 1500, blackMs: 60_000 });
    expect(set.status).toBe(200);
    const game = await waitFinished(board);
    expect(game).toMatchObject({ termination: "TIMEOUT", result: "BLACK_WIN" });
    await pollUntil(async () => (await pairingResult(driver, t.id, 1, board.pairingId)) === "BLACK_WIN", 10_000);
  });
});

test.describe("Online play — arbiter controls", () => {
  test("pause refuses moves, resume lets them through", async ({ driver }) => {
    const { t, boards } = await started(driver);
    const [board] = boards;
    const pause = await control(driver, t.id, board.gameId, { action: "pause" });
    expect(pause.status).toBe(200);
    expect((pause.body as { game: { status: string; turnStartedAt: number | null } }).game).toMatchObject({
      status: "PAUSED",
      turnStartedAt: null,
    });
    const refused = await board.white.move(board.gameId, "e2e4");
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("GAME_NOT_ACTIVE");
    // Pausing twice / resuming a running game are refused.
    const again = await control(driver, t.id, board.gameId, { action: "pause" });
    expect(again.status).toBe(409);
    expect((again.body as { code: string }).code).toBe("GAME_NOT_ACTIVE");

    const resume = await control(driver, t.id, board.gameId, { action: "resume" });
    expect(resume.status).toBe(200);
    expect((resume.body as { game: { status: string } }).game.status).toBe("ACTIVE");
    const notPaused = await control(driver, t.id, board.gameId, { action: "resume" });
    expect(notPaused.status).toBe(409);
    expect((notPaused.body as { code: string }).code).toBe("NOT_PAUSED");
    expect((await board.white.move(board.gameId, "e2e4")).status).toBe(200);

    // A malformed control is a 400.
    expect((await control(driver, t.id, board.gameId, { action: "explode" })).status).toBe(400);
    expect((await control(driver, t.id, board.gameId, { action: "set-clocks", whiteMs: -1, blackMs: 0 })).status).toBe(400);
  });

  test("adjudicate writes the result; abort writes none and the board restarts with a new game", async ({ driver }) => {
    const { t, boards } = await started(driver);
    const [b1, b2] = boards;

    const adj = await control(driver, t.id, b1.gameId, { action: "adjudicate", result: "DRAW" });
    expect(adj.status, JSON.stringify(adj.body)).toBe(200);
    expect((adj.body as { game: { termination: string; result: string } }).game).toMatchObject({
      termination: "ADJUDICATED",
      result: "DRAW",
    });
    expect(await pairingResult(driver, t.id, 1, b1.pairingId)).toBe("DRAW");
    // A finished game takes no more controls.
    const over = await control(driver, t.id, b1.gameId, { action: "pause" });
    expect(over.status).toBe(409);
    expect((over.body as { code: string }).code).toBe("GAME_OVER");

    await playLine(b2.white, b2.black, b2.gameId, ["e2e4"]);
    const abort = await control(driver, t.id, b2.gameId, { action: "abort" });
    expect(abort.status).toBe(200);
    expect((abort.body as { game: { status: string; result: string | null } }).game).toMatchObject({ status: "ABORTED", result: null });
    expect(await pairingResult(driver, t.id, 1, b2.pairingId)).toBe("NOT_PLAYED");
    const overview = await arbiterOverview(driver, t.id);
    expect(overview.rounds.find((r) => r.roundNumber === 1)?.startable).toBe(1);

    const restart = await control(driver, t.id, b2.gameId, { action: "restart" });
    expect(restart.status, JSON.stringify(restart.body)).toBe(200);
    const fresh = (restart.body as { game: { id: string; status: string; moves: string[] } }).game;
    expect(fresh.id).not.toBe(b2.gameId);
    expect(fresh).toMatchObject({ status: "ACTIVE", moves: [] });
    // The old id is gone; the players find the new game.
    expect((await b2.white.game(b2.gameId)).status).toBe(404);
    expect((await b2.white.mine()).body.games[0].id).toBe(fresh.id);
    // Restarting a running board is nothing to do.
    const twice = await control(driver, t.id, fresh.id, { action: "restart" });
    expect(twice.status).toBe(409);
    expect((twice.body as { code: string }).code).toBe("NOTHING_TO_DO");
  });

  test("start pressed twice starts nothing the second time; a round without pairings is refused", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    expect((await startRound(driver, t.id, 1)).status).toBe(404); // no round yet
    await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    await startRoundOk(driver, t.id, 1, 0);
    expect((await arbiterOverview(driver, t.id)).games).toHaveLength(2);
  });

  test("a foreign arbiter may read the online tab but not control a game", async ({ driver, arbiterFactory }) => {
    const { t, boards } = await started(driver);
    const foreign = await arbiterFactory();
    const read = await foreign.driver.rawRequest("GET", `/api/tournaments/${t.id}/online`);
    expect(read.status).toBe(200);
    expect((read.body as { games: unknown[] }).games).toHaveLength(2);
    const pgn = await foreign.driver.rawRequest("GET", `/api/tournaments/${t.id}/online/games/${boards[0].gameId}/pgn`);
    expect(pgn.status).toBe(200);
    const patch = await control(foreign.driver, t.id, boards[0].gameId, { action: "pause" });
    expect(patch.status).toBe(403);
    const start = await startRound(foreign.driver, t.id, 1);
    expect(start.status).toBe(403);
    const chat = await foreign.driver.rawRequest("POST", `/api/tournaments/${t.id}/online/games/${boards[0].gameId}/chat`, {
      text: "hi",
    });
    expect(chat.status).toBe(403);
  });
});
