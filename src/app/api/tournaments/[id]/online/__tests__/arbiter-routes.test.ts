/**
 * The arbiter routes of online play (docs/plans/online-play.md, "HTTP
 * contract"): the guards (read vs mutation), the game / round of the
 * tournament (404), the start and the controls with their audit entries,
 * the refusals (409 with their code), validation (400), chat, PGN and the
 * tournament stream.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameRow } from "@/lib/online/__tests__/game-row";
import type { GameRow } from "@/lib/online/store";

vi.mock("next/server", () => ({
  NextResponse: {
    json: vi.fn((body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 })),
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock("@/lib/auth-helpers", () => ({
  requireTournamentAccess: vi.fn(async () => ({ permission: "OWNER", session: { user: { id: "u1" } } })),
  requireTournamentReadAccess: vi.fn(async () => ({ session: { user: { id: "u1" } }, access: "READ_ONLY" })),
}));
vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn(async () => undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));
vi.mock("@/lib/db", () => ({ db: { round: { findFirst: vi.fn() } } }));
vi.mock("@/lib/online/store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/online/store")>()),
  loadGame: vi.fn(),
  loadGameOfBoard: vi.fn(),
}));
vi.mock("@/lib/online/play", () => ({ controlGame: vi.fn() }));
vi.mock("@/lib/online/start-round", () => ({ startOnlineGames: vi.fn() }));
vi.mock("@/lib/online/chat", () => ({ listChat: vi.fn(async () => []), postChat: vi.fn() }));
vi.mock("@/lib/online/archive", () => ({ loadArbiterOverview: vi.fn(async () => ({ rounds: [], games: [] })) }));

import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { logAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { loadArbiterOverview } from "@/lib/online/archive";
import { listChat, postChat } from "@/lib/online/chat";
import { ONLINE_REFUSALS } from "@/lib/online/decide";
import { publishChat, publishGame } from "@/lib/online/hub";
import { controlGame } from "@/lib/online/play";
import { startOnlineGames } from "@/lib/online/start-round";
import { loadGame, loadGameOfBoard, toView } from "@/lib/online/store";
import { GET as getOverview } from "../route";
import { GET as getStream } from "../stream/route";
import { POST as postStart } from "../rounds/[roundNumber]/start/route";
import { PATCH as patchGame } from "../games/[gameId]/route";
import { GET as getChat, POST as postChatRoute } from "../games/[gameId]/chat/route";
import { GET as getPgn } from "../games/[gameId]/pgn/route";

type Res = { status: number; body: Record<string, unknown> };
type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

const call = (
  handler: unknown,
  options: { body?: unknown; text?: string; params?: Record<string, string>; signal?: AbortSignal } = {},
) =>
  (handler as Handler)(
    {
      json: async () => options.body,
      text: async () => options.text ?? (options.body === undefined ? "" : JSON.stringify(options.body)),
      signal: options.signal,
    } as unknown as Request,
    { params: Promise.resolve({ id: "t1", gameId: "g1", roundNumber: "2", ...options.params }) },
  ) as unknown as Promise<Res>;

const denied = { error: { status: 403, body: { error: "forbidden" } } };
const view = { id: "g1", version: 2 };
let row: GameRow;

beforeEach(() => {
  vi.clearAllMocks();
  row = gameRow();
  vi.mocked(loadGame).mockImplementation(async () => row);
  vi.mocked(db.round.findFirst).mockResolvedValue({ id: "r1" } as never);
});

describe("guards", () => {
  it("reads use the read guard, mutations the access guard; a refusal answers the guard's response", async () => {
    vi.mocked(requireTournamentReadAccess).mockResolvedValue(denied as never);
    for (const handler of [getOverview, getStream, getChat, getPgn]) {
      expect((await call(handler)).status).toBe(403);
    }
    vi.mocked(requireTournamentReadAccess).mockReset();
    vi.mocked(requireTournamentAccess).mockResolvedValue(denied as never);
    expect((await call(postStart)).status).toBe(403);
    expect((await call(patchGame, { body: { action: "pause" } })).status).toBe(403);
    expect((await call(postChatRoute, { body: { text: "hi" } })).status).toBe(403);
    expect(controlGame).not.toHaveBeenCalled();
    expect(startOnlineGames).not.toHaveBeenCalled();
    vi.mocked(requireTournamentAccess).mockReset();
    vi.mocked(requireTournamentAccess).mockResolvedValue({ session: { user: { id: "u1" } } } as never);
    vi.mocked(requireTournamentReadAccess).mockResolvedValue({ session: { user: { id: "u1" } } } as never);
  });
});

describe("GET overview", () => {
  it("answers the overview of the tournament", async () => {
    expect(await call(getOverview)).toMatchObject({ status: 200, body: { rounds: [], games: [] } });
    expect(loadArbiterOverview).toHaveBeenCalledWith("t1", expect.any(Date));
  });
});

describe("a game of another tournament", () => {
  it("404 on every game route", async () => {
    row = gameRow({ tournamentId: "other" });
    for (const [handler, body] of [
      [patchGame, { action: "pause" }],
      [getChat, undefined],
      [postChatRoute, { text: "hi" }],
      [getPgn, undefined],
    ] as const) {
      expect((await call(handler, { body })).status).toBe(404);
    }
    expect(controlGame).not.toHaveBeenCalled();
  });
});

describe("POST start", () => {
  it("starts the round and audits it", async () => {
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: true, started: 4 });
    expect(await call(postStart)).toMatchObject({ status: 200, body: { started: 4 } });
    expect(db.round.findFirst).toHaveBeenCalledWith({ where: { tournamentId: "t1", roundNumber: 2 }, select: { id: true } });
    expect(startOnlineGames).toHaveBeenCalledWith({ tournamentId: "t1", roundId: "r1", only: undefined, now: expect.any(Date) });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ type: "ONLINE_ROUND_STARTED", meta: { roundNumber: 2, started: 4 } }),
    );
  });

  it("restarts one board and audits its board", async () => {
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: true, started: 1 });
    vi.mocked(loadGameOfBoard).mockResolvedValueOnce(gameRow({ id: "g9" }));
    await call(postStart, { body: { pairingId: "p1" } });
    expect(startOnlineGames).toHaveBeenCalledWith(expect.objectContaining({ only: { pairingId: "p1" } }));
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        meta: { roundNumber: 2, started: 1, pairingId: "p1", board: 3, gameId: "g9" },
      }),
    );
  });

  it("400 for a bad round number, a malformed body, both ids", async () => {
    expect((await call(postStart, { params: { roundNumber: "1.5" } })).status).toBe(400);
    expect((await call(postStart, { text: "{nope" })).status).toBe(400);
    expect((await call(postStart, { body: { pairingId: "p1", boardPairingId: "b1" } })).status).toBe(400);
    expect(startOnlineGames).not.toHaveBeenCalled();
  });

  it("404 for a round of another tournament or one gone meanwhile", async () => {
    vi.mocked(db.round.findFirst).mockResolvedValueOnce(null);
    expect((await call(postStart)).status).toBe(404);
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: false, code: "ROUND_GONE" });
    expect((await call(postStart)).status).toBe(404);
  });

  it.each(["ONLINE_PLAY_OFF", "ROUND_NOT_STARTABLE"] as const)("%s → 409 with its code, no audit", async (code) => {
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: false, code });
    expect(await call(postStart)).toMatchObject({ status: 409, body: { code, error: `errors.${code}` } });
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("PATCH game", () => {
  it("runs a control and audits it with its values", async () => {
    vi.mocked(controlGame).mockResolvedValueOnce({ ok: true, view: view as never });
    const res = await call(patchGame, { body: { action: "adjudicate", result: "DRAW" } });
    expect(res).toMatchObject({ status: 200, body: { game: view } });
    expect(controlGame).toHaveBeenCalledWith("g1", { action: "adjudicate", result: "DRAW" }, expect.any(Date));
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ONLINE_GAME_CONTROLLED",
        meta: { gameId: "g1", roundNumber: 2, board: 3, action: "adjudicate", result: "DRAW" },
      }),
    );
    vi.mocked(controlGame).mockResolvedValueOnce({ ok: true, view: view as never });
    await call(patchGame, { body: { action: "set-clocks", whiteMs: 1000, blackMs: 2000 } });
    expect(logAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ meta: expect.objectContaining({ action: "set-clocks", whiteMs: 1000, blackMs: 2000 }) }),
    );
  });

  it("400 for an unknown action", async () => {
    expect((await call(patchGame, { body: { action: "flip" } })).status).toBe(400);
  });

  it.each([...ONLINE_REFUSALS, "GAME_GONE"] as const)("refusal %s → 409 with its code", async (code) => {
    vi.mocked(controlGame).mockResolvedValueOnce({ ok: false, code });
    expect(await call(patchGame, { body: { action: "abort" } })).toMatchObject({ status: 409, body: { code } });
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("restart: the start of this board only, answered with the new game", async () => {
    row = gameRow({ team: true, status: "ABORTED" });
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: true, started: 1 });
    vi.mocked(loadGameOfBoard).mockResolvedValueOnce(gameRow({ id: "g2", team: true }));
    const res = await call(patchGame, { body: { action: "restart" } });
    expect(res.status).toBe(200);
    expect((res.body.game as { id: string }).id).toBe("g2");
    expect(controlGame).not.toHaveBeenCalled();
    expect(startOnlineGames).toHaveBeenCalledWith({
      tournamentId: "t1",
      roundId: "r1",
      only: { boardPairingId: "bp1" },
      now: expect.any(Date),
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ meta: expect.objectContaining({ action: "restart", newGameId: "g2" }) }),
    );
  });

  it("restart refusals: nothing to restart, online play off, round gone", async () => {
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: true, started: 0 });
    expect(await call(patchGame, { body: { action: "restart" } })).toMatchObject({ status: 409, body: { code: "NOTHING_TO_DO" } });
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: false, code: "ONLINE_PLAY_OFF" });
    expect(await call(patchGame, { body: { action: "restart" } })).toMatchObject({ status: 409, body: { code: "ONLINE_PLAY_OFF" } });
    vi.mocked(startOnlineGames).mockResolvedValueOnce({ ok: false, code: "ROUND_GONE" });
    expect(await call(patchGame, { body: { action: "restart" } })).toMatchObject({ status: 409, body: { code: "GAME_GONE" } });
  });
});

describe("chat", () => {
  it("lists the messages and posts as ARBITER with the user", async () => {
    vi.mocked(listChat).mockResolvedValueOnce([{ id: "m1" }] as never);
    expect(await call(getChat)).toMatchObject({ status: 200, body: { messages: [{ id: "m1" }] } });
    vi.mocked(postChat).mockResolvedValueOnce({ ok: true, message: { id: "m2" } as never });
    expect(await call(postChatRoute, { body: { text: "Please continue" } })).toMatchObject({ status: 201 });
    expect(postChat).toHaveBeenCalledWith({ gameId: "g1", sender: "ARBITER", text: "Please continue", userId: "u1" });
  });

  it("409 CHAT_OFF, 400 for an empty text", async () => {
    expect((await call(postChatRoute, { body: { text: "" } })).status).toBe(400);
    row = gameRow({ tournament: { ...gameRow().tournament, onlineChatEnabled: false } });
    expect(await call(postChatRoute, { body: { text: "hi" } })).toMatchObject({ status: 409, body: { code: "CHAT_OFF" } });
  });
});

describe("GET pgn", () => {
  it("serves the running game's PGN", async () => {
    const res = (await call(getPgn)) as unknown as Response;
    expect(res.headers.get("Content-Type")).toBe("application/x-chess-pgn; charset=utf-8");
    expect(await res.text()).toContain('[Event "Open 2026"]');
  });
});

describe("GET stream", () => {
  const decoder = new TextDecoder();
  afterEach(() => vi.useRealTimers());

  it("forwards the tournament's game and chat events, heartbeats, leaves on abort", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const res = (await call(getStream, { signal: controller.signal })) as unknown as Response;
    expect(res.headers.get("Cache-Control")).toBe("no-cache, no-transform");
    const reader = res.body!.getReader();
    const next = async () => decoder.decode((await reader.read()).value);

    publishGame(toView(gameRow({ version: 3 }), new Date()), "t1");
    publishGame(toView(gameRow({ version: 4 }), new Date()), "other-tournament");
    const game = await next();
    expect(game.startsWith("event: game\n")).toBe(true);
    expect(game).toContain('"version":3');

    publishChat("g1", { id: "m1", sender: "WHITE", text: "hi", createdAt: "2026-12-15T10:00:00.000Z" }, "t1");
    expect(await next()).toBe(
      'event: chat\ndata: {"gameId":"g1","message":{"id":"m1","sender":"WHITE","text":"hi","createdAt":"2026-12-15T10:00:00.000Z"}}\n\n',
    );

    vi.advanceTimersByTime(25_000);
    expect(await next()).toBe(": ping\n\n");

    controller.abort();
    expect((await reader.read()).done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
