/**
 * Online play (docs/plans/online-play.md): the player's SSE stream and the
 * game chat (players + arbiters, tournament switch).
 */
import { test, expect } from "../../../fixtures/base";
import {
  boardsOf,
  createOnlineTournament,
  startRoundOk,
  type OnlineGameView,
  type SseEvent,
} from "../../../helpers/online-play";

test.describe("Online play — live stream", () => {
  test("the stream sends the game and presence first, then a game event per move", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [board] = await boardsOf(driver, t, round);

    const stream = await board.black.openStream(board.gameId);
    try {
      expect(stream.status).toBe(200);
      expect(stream.response.headers.get("content-type")).toContain("text/event-stream");
      const first = await stream.waitFor((e) => e.event === "game");
      const firstVersion = (first.data as OnlineGameView).version;
      expect((first.data as OnlineGameView).id).toBe(board.gameId);
      const presence = await stream.waitFor((e) => e.event === "presence");
      expect(presence.data).toMatchObject({ BLACK: true });

      const moved = await board.white.move(board.gameId, "e2e4");
      expect(moved.status).toBe(200);
      const isNewer = (e: SseEvent) =>
        e.event === "game" && (e.data as OnlineGameView).version > firstVersion;
      const next = await stream.waitFor(isNewer);
      expect((next.data as OnlineGameView).moves).toEqual(["e2e4"]);
      expect((next.data as OnlineGameView).version).toBe(moved.body.game.version);

      // A chat message arrives on the stream too.
      expect((await board.white.say(board.gameId, "good luck")).status).toBe(201);
      const chat = await stream.waitFor((e) => e.event === "chat");
      expect(chat.data).toMatchObject({ sender: "WHITE", text: "good luck" });
    } finally {
      stream.close();
    }
  });
});

test.describe("Online play — chat", () => {
  test("players and the arbiter talk; the length limit holds", async ({ driver }) => {
    const t = await createOnlineTournament(driver);
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [board, board2] = await boardsOf(driver, t, round);

    const posted = await board.white.say(board.gameId, "  hello there  ");
    expect(posted.status, posted.text).toBe(201);
    expect(posted.body.message).toMatchObject({ sender: "WHITE", text: "hello there" });

    const list = await board.black.chat(board.gameId);
    expect(list.status).toBe(200);
    expect(list.body.messages.map((m) => [m.sender, m.text])).toEqual([["WHITE", "hello there"]]);

    expect((await board.black.say(board.gameId, "x".repeat(501))).status).toBe(400);
    expect((await board.black.say(board.gameId, "x".repeat(500))).status).toBe(201);
    expect((await board.black.say(board.gameId, "   ")).status).toBe(400);
    // Neither strangers nor anonymous visitors read or write it.
    expect((await board2.white.chat(board.gameId)).status).toBe(403);
    expect((await t.anonymous().say(board.gameId, "hi")).status).toBe(403);

    const arbiter = await driver.rawRequest("POST", `/api/tournaments/${t.id}/online/games/${board.gameId}/chat`, {
      text: "Arbiter here",
    });
    expect(arbiter.status, JSON.stringify(arbiter.body)).toBe(201);
    for (const seat of [board.white, board.black]) {
      const msgs = (await seat.chat(board.gameId)).body.messages;
      expect(msgs[msgs.length - 1]).toMatchObject({ sender: "ARBITER", text: "Arbiter here" });
    }
    const arbiterList = await driver.rawRequest("GET", `/api/tournaments/${t.id}/online/games/${board.gameId}/chat`);
    expect(arbiterList.status).toBe(200);
    expect((arbiterList.body as { messages: unknown[] }).messages).toHaveLength(3);
  });

  test("with the chat off, posting is refused with CHAT_OFF", async ({ driver }) => {
    const t = await createOnlineTournament(driver, { chat: false });
    const round = await driver.generateRound(t.id);
    await startRoundOk(driver, t.id, 1, 2);
    const [board] = await boardsOf(driver, t, round);
    expect((await board.white.game(board.gameId)).body.chatEnabled).toBe(false);
    const post = await board.white.say(board.gameId, "hello");
    expect(post.status).toBe(409);
    expect(post.body.code).toBe("CHAT_OFF");
    const arbiter = await driver.rawRequest("POST", `/api/tournaments/${t.id}/online/games/${board.gameId}/chat`, {
      text: "hello",
    });
    expect(arbiter.status).toBe(409);
    expect((arbiter.body as { code: string }).code).toBe("CHAT_OFF");
  });
});
